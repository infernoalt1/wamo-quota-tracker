
import { Problem, User, Quota, Round, ProblemStatus, Topic, Comment, Notification, VoteBucket, VotingQuotaProgress, VotingTriple, VotingUserProgress } from './types';

// --- CONFIGURATION ---
const USE_MOCK_BACKEND = false;

// Prefer an explicit API URL when the frontend and backend are deployed separately.
// Otherwise, keep the existing local-dev and same-origin production behavior.
const configuredApiUrl = import.meta.env.VITE_API_URL?.trim().replace(/\/+$/, '');
const API_BASE_URL = configuredApiUrl || '';

const ROUND_TARGET_CACHE_KEY = 'probfair_round_target_sizes';

const getSafeRoundSize = (value: unknown, fallback = 10) => {
  if (value === '' || value === null || value === undefined) return fallback;
  const parsed = Math.floor(Number(value));
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(1, Math.min(50, parsed));
};

const readRoundTargetCache = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(ROUND_TARGET_CACHE_KEY) || '{}');
  } catch {
    return {};
  }
};

const rememberRoundTargetSize = (roundId: string | undefined, targetSize: number) => {
  if (!roundId) return;
  const cache = readRoundTargetCache();
  cache[roundId] = getSafeRoundSize(targetSize);
  localStorage.setItem(ROUND_TARGET_CACHE_KEY, JSON.stringify(cache));
};

const readApiError = async (res: Response, fallback: string) => {
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const data = await res.json().catch(() => null);
    return data?.error || data?.rejectionReason || fallback;
  }
  const text = await res.text().catch(() => '');
  if (text.trim().startsWith('<!DOCTYPE') || text.trim().startsWith('<html')) {
    return `${fallback}. The API returned HTML instead of JSON; check that the backend server is running and the frontend is using the correct API URL.`;
  }
  return text || fallback;
};

const normalizeRound = (round: any, fallbackTargetSize = 10): Round => {
  const cache = readRoundTargetCache();
  const targetSize = getSafeRoundSize(
    round.targetSize ??
    round.target_size ??
    round.slotCount ??
    round.slot_count ??
    round.capacity ??
    round.roundSize ??
    round.round_size ??
    round.desiredProblemCount ??
    round.desired_problem_count ??
    cache[round.id] ??
    fallbackTargetSize
  );

  rememberRoundTargetSize(round.id, targetSize);

  return {
    ...round,
    targetSize,
    finalized: round.finalized === true || round.status === 'finalized',
    // This is the actual number currently assigned, if the backend provides it.
    // Do not use it as the round capacity.
    problemCount: Number(round.problemCount ?? round.problem_count ?? 0),
  };
};

// --- INTERFACE ---

export const api = {
  // Auth
  login: async (loginIdOrEmail: string, password?: string): Promise<{ user: User, token?: string }> => {
    if (USE_MOCK_BACKEND) return mockApi.login(loginIdOrEmail, password);
    
    const res = await fetch(`${API_BASE_URL}/auth/login`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: loginIdOrEmail, password })
    });
    if (!res.ok) throw new Error('Login failed');
    const data = await res.json();
    if (data.accessToken) {
        localStorage.setItem('token', data.accessToken);
    }
    return data;
  },

  guestLogin: async (): Promise<{ user: User, token?: string }> => {
    if (USE_MOCK_BACKEND) throw new Error("Guest login not mocked");
    
    const res = await fetch(`${API_BASE_URL}/auth/guest-login`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' }
    });
    if (!res.ok) throw new Error('Guest login failed');
    const data = await res.json();
    if (data.accessToken) {
        localStorage.setItem('token', data.accessToken);
    }
    return data;
  },

  getMe: async (): Promise<User> => {
      if (USE_MOCK_BACKEND) {
          const id = localStorage.getItem('mock_user_id');
          if (!id) throw new Error('No session');
          const users = await mockApi.getUsers();
          const user = users.find(u => u.id === id);
          if (user) return user;
          throw new Error('Session invalid');
      }
      const res = await fetch(`${API_BASE_URL}/auth/me`, { headers: getAuthHeader() });
      if (!res.ok) throw new Error('Session invalid');
      return res.json();
  },

  logout: async () => {
    const res = await fetch(API_BASE_URL + '/auth/logout', { method: 'POST', credentials: 'include' });
    if (!res.ok) throw new Error('Sign out failed. Please retry.');
    // Discard downloaded content on sign out, retaining IndexedDB/local saves.
    try {
      if ('caches' in window) await Promise.all((await caches.keys()).map(key => caches.delete(key)));
      if ('serviceWorker' in navigator) await Promise.all((await navigator.serviceWorker.getRegistrations()).map(registration => registration.unregister()));
    } catch { /* Browser storage restrictions must not prevent sign out. */ }
    localStorage.removeItem('token');
    localStorage.removeItem('mock_user_id');
  },

  // Users
  getUsers: async (): Promise<User[]> => {
    if (USE_MOCK_BACKEND) return mockApi.getUsers();
    
    const res = await fetch(`${API_BASE_URL}/api/users`, { headers: getAuthHeader() });
    if (!res.ok) throw new Error('Failed to fetch users');
    return res.json();
  },

  createUser: async (user: Partial<User>): Promise<User> => {
    if (USE_MOCK_BACKEND) return mockApi.addUser(user);

    // Re-using auth register endpoint for creating users via Admin panel
    const res = await fetch(`${API_BASE_URL}/auth/register`, {
      method: 'POST',
      headers: { ...getAuthHeader(), 'Content-Type': 'application/json' },
      body: JSON.stringify({
          name: user.name,
          email: `${user.name?.toLowerCase().replace(/\s/g, '')}@probfair.org`, // Auto-gen email for login ID
          password: user.password,
          role: user.role || 'writer',
          avatarUrl: user.avatarUrl || null
      })
    });
    if (!res.ok) throw new Error('Failed to create user');
    return res.json();
  },

  updateUser: async (user: Partial<User> & { id: string }): Promise<void> => {
    if (USE_MOCK_BACKEND) return mockApi.updateUser(user);

    const res = await fetch(`${API_BASE_URL}/api/users/${user.id}`, {
      method: 'PUT',
      headers: { ...getAuthHeader(), 'Content-Type': 'application/json' },
      body: JSON.stringify(user)
    });
    if (!res.ok) throw new Error('Update failed');
  },

  deleteUser: async (id: string): Promise<void> => {
    if (USE_MOCK_BACKEND) return mockApi.deleteUser(id);
    
    const res = await fetch(`${API_BASE_URL}/api/users/${id}`, {
        method: 'DELETE',
        headers: getAuthHeader()
    });
    if (!res.ok) throw new Error('Delete failed');
  },

  // Problems
  getProblems: async (): Promise<Problem[]> => {
    if (USE_MOCK_BACKEND) return mockApi.getProblems();
    
    const res = await fetch(`${API_BASE_URL}/api/problems`, {
        headers: getAuthHeader() 
    });
    if (!res.ok) throw new Error('Failed to fetch problems');
    return res.json();
  },

  submitProblem: async (problem: Partial<Problem>): Promise<void> => {
    if (USE_MOCK_BACKEND) return mockApi.submitProblem(problem);

    const res = await fetch(`${API_BASE_URL}/api/problems`, {
      method: 'POST',
      headers: { ...getAuthHeader(), 'Content-Type': 'application/json' },
      body: JSON.stringify(problem)
    });
    if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.rejectionReason || 'Submission failed');
    }
  },

  updateProblem: async (problemId: string, problem: Partial<Problem>): Promise<void> => {
    if (USE_MOCK_BACKEND) return; // Not implemented for mock
    
    const res = await fetch(`${API_BASE_URL}/api/problems/${problemId}`, {
      method: 'PUT',
      headers: { ...getAuthHeader(), 'Content-Type': 'application/json' },
      body: JSON.stringify(problem)
    });
    if (!res.ok) {
        if (res.status === 409) {
            throw new Error('CONFLICT: This problem has been edited by someone else. Please refresh and try again.');
        }
        // Try to get error message from server
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Update problem failed');
    }
  },

  deleteProblem: async (problemId: string, reason?: string): Promise<void> => {
    if (USE_MOCK_BACKEND) return;

    const res = await fetch(`${API_BASE_URL}/api/problems/${problemId}`, {
      method: 'DELETE',
      headers: { ...getAuthHeader(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: reason || null })
    });
    if (!res.ok) throw new Error('Delete problem failed');
  },

  getDeletedProblems: async (): Promise<Problem[]> => {
    if (USE_MOCK_BACKEND) return [];
    const res = await fetch(`${API_BASE_URL}/api/problems/deleted`, { headers: getAuthHeader() });
    if (!res.ok) throw new Error('Failed to fetch deleted problems');
    return res.json();
  },

  restoreProblem: async (problemId: string): Promise<void> => {
    if (USE_MOCK_BACKEND) return;
    const res = await fetch(`${API_BASE_URL}/api/problems/${problemId}/restore`, {
      method: 'POST',
      headers: getAuthHeader()
    });
    if (!res.ok) throw new Error('Restore problem failed');
  },
  
  updateProblemStatus: async (problemId: string, status: ProblemStatus): Promise<void> => {
    if (USE_MOCK_BACKEND) return; 

    const res = await fetch(`${API_BASE_URL}/api/problems/${problemId}/status`, {
      method: 'PATCH',
      headers: { ...getAuthHeader(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ status })
    });
    if (!res.ok) throw new Error('Status update failed');
  },

  // New: Remove from Round (Separate logic for many-to-many)
  removeFromRound: async (problemId: string, roundId: string): Promise<void> => {
    if (USE_MOCK_BACKEND) return;
    const res = await fetch(`${API_BASE_URL}/api/problems/${problemId}/round/${roundId}`, {
        method: 'DELETE',
        headers: getAuthHeader()
    });
    if (!res.ok) throw new Error('Failed to remove from round');
  },

  // New: Reorder Round
  reorderRound: async (problemIds: string[], roundId?: string, slotIndexes?: number[]): Promise<void> => {
    if (USE_MOCK_BACKEND) return; 

    const res = await fetch(`${API_BASE_URL}/api/rounds/reorder`, {
      method: 'POST',
      headers: { ...getAuthHeader(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ problems: problemIds, roundId, slotIndexes })
    });
    if (!res.ok) throw new Error('Reorder failed');
  },

  toggleVote: async (problemId: string): Promise<void> => {
    if (USE_MOCK_BACKEND) return mockApi.toggleVote(problemId);

    const res = await fetch(`${API_BASE_URL}/api/problems/${problemId}/vote`, {
      method: 'POST',
      headers: getAuthHeader()
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new Error(data?.error || 'Vote failed');
    }
  },

  getVotingQuotas: async (): Promise<VotingQuotaProgress[]> => {
    if (USE_MOCK_BACKEND) return [];
    const res = await fetch(`${API_BASE_URL}/api/voting/quotas`, { headers: getAuthHeader() });
    if (!res.ok) throw new Error(await readApiError(res, 'Failed to fetch voting quotas'));
    return res.json();
  },

  getAdminVotingProgress: async (): Promise<Record<string, VotingUserProgress[]>> => {
    if (USE_MOCK_BACKEND) return {};
    const res = await fetch(`${API_BASE_URL}/api/voting/admin-progress`, { headers: getAuthHeader() });
    if (!res.ok) throw new Error(await readApiError(res, 'Failed to fetch admin voting progress'));
    return res.json();
  },

  getNextVotingTriple: async (quotaId: string, bucket: VoteBucket | 'auto' = 'auto'): Promise<VotingTriple> => {
    if (USE_MOCK_BACKEND) throw new Error('Mock voting is not implemented');
    const params = new URLSearchParams({ quotaId, bucket });
    const res = await fetch(`${API_BASE_URL}/api/voting/next?${params.toString()}`, { headers: getAuthHeader() });
    if (!res.ok) {
      throw new Error(await readApiError(res, 'Failed to fetch voting set'));
    }
    return res.json();
  },

  submitComparisonVote: async (payload: {
    quotaId: string;
    bucket: VoteBucket;
    shownProblemIds: string[];
    selectedProblemId: string;
    responseTimeMs?: number;
    detailsOpened?: boolean;
  }): Promise<{ success: boolean; progress: VotingQuotaProgress; optional: boolean; lowConfidence: boolean }> => {
    if (USE_MOCK_BACKEND) throw new Error('Mock voting is not implemented');
    const res = await fetch(`${API_BASE_URL}/api/voting/submit`, {
      method: 'POST',
      headers: { ...getAuthHeader(), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      throw new Error(await readApiError(res, 'Failed to submit comparison vote'));
    }
    return res.json();
  },

  skipComparisonSet: async (payload: {
    quotaId: string;
    bucket: VoteBucket;
    shownProblemIds: string[];
    reason?: string;
    responseTimeMs?: number;
    detailsOpened?: boolean;
  }): Promise<{ success: boolean; progress: VotingQuotaProgress }> => {
    if (USE_MOCK_BACKEND) throw new Error('Mock voting is not implemented');
    const res = await fetch(`${API_BASE_URL}/api/voting/skip`, {
      method: 'POST',
      headers: { ...getAuthHeader(), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      throw new Error(await readApiError(res, 'Failed to skip comparison set'));
    }
    return res.json();
  },

  resetVotes: async (): Promise<void> => {
    if (USE_MOCK_BACKEND) return; 
    
    const res = await fetch(`${API_BASE_URL}/api/admin/reset-votes`, {
      method: 'POST',
      headers: getAuthHeader()
    });
    if (!res.ok) throw new Error('Reset failed');
  },
  
  // New: Bulk Parsing
  parseBulkLatex: async (text: string, defaultTopics: Topic[], defaultDifficulty: number): Promise<any[]> => {
      const res = await fetch(`${API_BASE_URL}/api/problems/bulk-parse`, {
          method: 'POST',
          headers: { ...getAuthHeader(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, defaultTopics, defaultDifficulty })
      });
      if (!res.ok) throw new Error("Parsing failed");
      const data = await res.json();
      return data.problems;
  },

  // Notifications
  getNotifications: async (): Promise<Notification[]> => {
    const res = await fetch(`${API_BASE_URL}/api/notifications`, { headers: getAuthHeader() });
    if (!res.ok) throw new Error('Failed to fetch notifications');
    return res.json();
  },

  markNotificationRead: async (id: string): Promise<void> => {
    const res = await fetch(`${API_BASE_URL}/api/notifications/${id}/read`, {
      method: 'PATCH',
      headers: getAuthHeader()
    });
    if (!res.ok) throw new Error('Failed to mark notification read');
  },

  markAllNotificationsRead: async (): Promise<void> => {
    const res = await fetch(`${API_BASE_URL}/api/notifications/read-all`, {
      method: 'POST',
      headers: getAuthHeader()
    });
    if (!res.ok) throw new Error('Failed to mark all notifications read');
  },

  // Comments
  getComments: async (problemId: string): Promise<Comment[]> => {
    if (USE_MOCK_BACKEND) return [];
    const res = await fetch(`${API_BASE_URL}/api/problems/${problemId}/comments`, { headers: getAuthHeader() });
    if (!res.ok) throw new Error('Failed to fetch comments');
    return res.json();
  },

  postComment: async (problemId: string, text: string): Promise<Comment> => {
    if (USE_MOCK_BACKEND) throw new Error("Mock not impl");
    const res = await fetch(`${API_BASE_URL}/api/problems/${problemId}/comments`, {
        method: 'POST',
        headers: { ...getAuthHeader(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ text })
    });
    if (!res.ok) throw new Error('Post failed');
    return res.json();
  },

  // Quotas
  getQuotas: async (): Promise<Quota[]> => {
    if (USE_MOCK_BACKEND) return mockApi.getQuotas();
    const res = await fetch(`${API_BASE_URL}/api/quotas`, { headers: getAuthHeader() });
    if (!res.ok) throw new Error('Failed to fetch rounds');
    return res.json();
  },

  createQuota: async (quota: Partial<Quota> & { assignedUserIds?: string[] }): Promise<Quota> => {
      if (USE_MOCK_BACKEND) return mockApi.addQuota(quota);

      const res = await fetch(`${API_BASE_URL}/api/quotas`, {
        method: 'POST',
        headers: { ...getAuthHeader(), 'Content-Type': 'application/json' },
        body: JSON.stringify(quota)
      });
      if (!res.ok) throw new Error('Failed to create quota');
      return res.json();
  },

  updateQuota: async (quota: Partial<Quota> & { id: string; assignedUserIds?: string[] }): Promise<void> => {
    if (USE_MOCK_BACKEND) return mockApi.updateQuota(quota as Quota);

    const res = await fetch(`${API_BASE_URL}/api/quotas/${quota.id}`, {
      method: 'PUT',
      headers: { ...getAuthHeader(), 'Content-Type': 'application/json' },
      body: JSON.stringify(quota)
    });
    if (!res.ok) throw new Error('Update failed');
  },

  // Rounds
  getRounds: async (): Promise<Round[]> => {
    if (USE_MOCK_BACKEND) return [];
    const res = await fetch(`${API_BASE_URL}/api/rounds`, { headers: getAuthHeader() });
    if (!res.ok) throw new Error("Failed to fetch rounds");

    const data = await res.json();
    const rounds = Array.isArray(data) ? data : (data.rounds || []);
    return rounds.map((round: any) => normalizeRound(round));
  },

  createRound: async (round: Partial<Round>): Promise<Round> => {
    if (USE_MOCK_BACKEND) return {} as Round;

    const targetSize = getSafeRoundSize(round.targetSize);

    const res = await fetch(`${API_BASE_URL}/api/rounds`, {
        method: 'POST',
        headers: { ...getAuthHeader(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...round,
          targetSize,
        })
    });

    if (!res.ok) throw new Error("Failed to create round");

    const data = await res.json();
    const normalized = normalizeRound(data, targetSize);
    rememberRoundTargetSize(normalized.id, targetSize);
    return normalized;
  },

  updateRound: async (round: Partial<Round> & { id: string }): Promise<void> => {
    if (USE_MOCK_BACKEND) return;

    const targetSize = getSafeRoundSize(round.targetSize ?? readRoundTargetCache()[round.id]);

    const res = await fetch(`${API_BASE_URL}/api/rounds/${round.id}`, {
        method: 'PUT',
        headers: { ...getAuthHeader(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...round,
          targetSize,
        })
    });

    if (!res.ok) throw new Error("Update round failed");
    rememberRoundTargetSize(round.id, targetSize);
  },

  setRoundFinalized: async (roundId: string, finalized: boolean): Promise<Round> => {
    if (USE_MOCK_BACKEND) return {} as Round;
    const res = await fetch(`${API_BASE_URL}/api/rounds/${roundId}/finalized`, {
      method: 'PATCH',
      headers: { ...getAuthHeader(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ finalized })
    });
    if (!res.ok) throw new Error(await readApiError(res, 'Update round status failed'));
    return normalizeRound(await res.json());
  },

  deleteRound: async (id: string): Promise<void> => {
    if (USE_MOCK_BACKEND) return;
    const res = await fetch(`${API_BASE_URL}/api/rounds/${id}`, {
        method: 'DELETE',
        headers: getAuthHeader()
    });
    if (!res.ok) throw new Error("Delete round failed");
  },

  // Helpers
  _updateMockUser: (user: User) => { if(USE_MOCK_BACKEND) mockApi.updateUser(user) },
  _addMockQuota: (quota: Quota) => { if(USE_MOCK_BACKEND) mockApi.addQuota(quota) },
  _addMockUser: (user: User) => { if(USE_MOCK_BACKEND) mockApi.addUser(user) },
};

// --- HELPER: Auth Header ---
function getAuthHeader() {
    const token = localStorage.getItem('token');
    const headers: Record<string, string> = {};
    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }
    return headers;
}

// --- MOCK IMPLEMENTATION (LOCAL STORAGE) ---
const DEFAULT_USERS: User[] = [];
const DEFAULT_QUOTAS: Quota[] = [];
const mockApi = {
  login: async (loginIdOrEmail: string, password?: string) => ({ user: {} as User }),
  getUsers: async () => [] as User[],
  updateUser: (user: Partial<User> & { id: string }) => {},
  deleteUser: (id: string) => {},
  addUser: (user: Partial<User> | User) => ({} as User),
  getProblems: async () => [] as Problem[],
  submitProblem: async (problem: Partial<Problem>) => {},
  toggleVote: async (problemId: string) => {},
  getQuotas: async () => [] as Quota[],
  updateQuota: (quota: Quota) => {},
  addQuota: (quota: Partial<Quota> | Quota) => ({} as Quota)
};
