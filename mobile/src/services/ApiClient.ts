/**
 * Mobile API Client - Connects mobile app to backend services
 * 
 * Features:
 * - Type-safe API calls matching backend endpoints
 * - Error handling with user-friendly messages
 * - Request/response logging for debugging
 * - Authentication token management
 * - Offline handling and retry logic
 */

import { Platform } from 'react-native';

// ─── Configuration ────────────────────────────────────────────────────────────

export const API_BASE_URL = __DEV__
  ? Platform.OS === 'ios' ? 'http://localhost:3001' : 'http://10.0.2.2:3001'
  : 'https://api.tamgora.app';

/** Origin of the Next.js web app for `/api/*` routes that are not part of the Rust `/api/v1` API. */
export const WEB_API_BASE_URL = process.env.EXPO_PUBLIC_WEB_API_URL ?? (__DEV__
  ? Platform.OS === 'android' ? 'http://10.0.2.2:3000' : 'http://localhost:3000'
  : 'https://tamgora.app');

const API_TIMEOUT = 15000; // 15 seconds

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    fieldErrors?: Array<{ field: string; message: string }>;
  };
  message?: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface Bounty {
  id: string;
  title: string;
  description: string;
  budget: number;
  deadline: string;
  difficulty: 'beginner' | 'intermediate' | 'advanced' | 'expert';
  category: string;
  tags: string[];
  applicants: number;
  status: 'open' | 'in-progress' | 'completed';
  creator: {
    id: string;
    name: string;
  };
}

export interface Creator {
  id: string;
  name: string;
  title: string;
  discipline: string;
  bio: string;
  avatar: string;
  coverImage: string;
  tagline: string;
  portfolio?: string;
  skills: string[];
  hourlyRate?: number;
  rating?: number;
  reviewCount?: number;
}

export interface Review {
  id: string;
  creatorId: string;
  rating: number;
  title: string;
  body: string;
  reviewerName: string;
  createdAt: string;
  verified: boolean;
}

export interface BountyApplication {
  bountyId: string;
  freelancer: string;
  proposal: string;
  proposedBudget: number;
  timeline: number;
}

/** A message as returned by `GET /api/messages` (server/services/messages.ts). */
export interface MessagePayload {
  id: string;
  threadId: string;
  senderId: string;
  recipientId: string;
  ciphertext: string;
  iv: string;
  createdAt: string;
  status?: string;
  readBy?: string[];
  metadata?: Record<string, unknown>;
}

/** A creator profile as returned by `GET /api/creators`. */
export interface CreatorProfilePayload {
  id: string;
  userId: string;
  displayName: string;
  bio: string | null;
  avatar: string | null;
  discipline: string | null;
  skills: string[];
  rating: number;
  completedProjects: number;
  hourlyRate: number | null;
  acceptingWork: boolean;
  firstActiveAt?: string | null;
}

/** Response from `POST /api/translate`. */
export interface TranslationApiResponse {
  translatedText: string;
  sourceLocale?: string;
  targetLocale?: string;
}

// ─── Error Classes ────────────────────────────────────────────────────────────

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public fieldErrors?: Array<{ field: string; message: string }>
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export class NetworkError extends Error {
  constructor(message: string = 'Network request failed') {
    super(message);
    this.name = 'NetworkError';
  }
}

// ─── API Client Class ─────────────────────────────────────────────────────────

class ApiClient {
  private authToken: string | null = null;
  private refreshToken: string | null = null;

  setAuthToken(token: string, refresh?: string) {
    this.authToken = token;
    if (refresh) {
      this.refreshToken = refresh;
    }
  }

  clearAuth() {
    this.authToken = null;
    this.refreshToken = null;
  }

  private async request<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<T> {
    const url = `${API_BASE_URL}/api/v1${endpoint}`;
    
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      ...options.headers as Record<string, string>,
    };

    if (this.authToken) {
      headers.Authorization = `Bearer ${this.authToken}`;
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), API_TIMEOUT);

      const response = await fetch(url, {
        ...options,
        headers,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      let responseData: ApiResponse<T>;
      try {
        responseData = await response.json();
      } catch {
        throw new NetworkError('Invalid response format');
      }

      if (!responseData.success) {
        throw new ApiError(
          responseData.error?.code || 'UNKNOWN_ERROR',
          responseData.error?.message || 'Request failed',
          responseData.error?.fieldErrors
        );
      }

      return responseData.data!;
    } catch (error) {
      if (error instanceof ApiError) {
        throw error;
      }
      
      if (error instanceof TypeError || (error as any)?.name === 'AbortError') {
        throw new NetworkError('Network connection failed');
      }
      
      throw new NetworkError(error instanceof Error ? error.message : 'Unknown error');
    }
  }

  /**
   * Call a web-app route under `/api` that returns plain JSON (no `success`
   * envelope), mapping HTTP and network failures to the same error classes.
   */
  private async requestJson<T>(path: string, options: RequestInit = {}): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(options.headers as Record<string, string>),
    };
    if (this.authToken) headers.Authorization = `Bearer ${this.authToken}`;
    // Messages and session tokens must never travel in clear text outside dev.
    if (!__DEV__ && !WEB_API_BASE_URL.startsWith('https://')) {
      throw new NetworkError('Refusing to call a non-HTTPS API in a release build');
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), API_TIMEOUT);
    let response: Response;
    try {
      response = await fetch(`${WEB_API_BASE_URL}${path}`, { ...options, headers, signal: controller.signal });
    } catch (error) {
      throw new NetworkError(error instanceof Error ? error.message : 'Network connection failed');
    } finally {
      clearTimeout(timeoutId);
    }

    let body: any;
    try {
      body = await response.json();
    } catch {
      throw new NetworkError('Invalid response format');
    }
    if (!response.ok) {
      const err = body?.error;
      throw new ApiError(
        (typeof err === 'object' && err?.code) || `HTTP_${response.status}`,
        (typeof err === 'object' ? err?.message : err) || 'Request failed',
      );
    }
    return body as T;
  }

  // ─── Messaging Endpoints ───────────────────────────────────────────────────

  async getMessages(params: {
    threadId: string;
    cursor?: string;
    limit?: number;
  }): Promise<{ messages: MessagePayload[]; nextCursor: string | null }> {
    const query = new URLSearchParams({ threadId: params.threadId });
    if (params.cursor) query.set('cursor', params.cursor);
    if (params.limit) query.set('limit', String(params.limit));
    return this.requestJson(`/api/messages?${query.toString()}`);
  }

  /** `POST /api/messages` — same payload the web app sends (hooks/useMessages.ts). */
  async sendMessage(params: {
    id: string;
    threadId: string;
    recipientId: string;
    ciphertext: string;
    iv: string;
    metadata?: Record<string, unknown>;
  }): Promise<{ ok: boolean; message: MessagePayload }> {
    return this.requestJson('/api/messages', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async translateMessage(params: {
    text: string;
    sourceLocale?: string;
    targetLocale: string;
  }): Promise<TranslationApiResponse> {
    return this.requestJson('/api/translate', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  // ─── Directory Endpoints ───────────────────────────────────────────────────

  async getCreatorDirectory(params: {
    cursor?: string;
    limit?: number;
    search?: string;
    role?: string;
  } = {}): Promise<{ data: CreatorProfilePayload[]; nextCursor: string | null; hasMore: boolean }> {
    const query = new URLSearchParams();
    if (params.cursor) query.set('cursor', params.cursor);
    if (params.limit) query.set('limit', String(params.limit));
    if (params.search) query.set('search', params.search);
    if (params.role) query.set('role', params.role);
    const qs = query.toString();
    return this.requestJson(`/api/creators${qs ? `?${qs}` : ''}`);
  }

  // ─── Bounty Endpoints ──────────────────────────────────────────────────────

  async getBounties(params: {
    page?: number;
    limit?: number;
    difficulty?: string;
    category?: string;
  } = {}): Promise<PaginatedResponse<Bounty>> {
    const searchParams = new URLSearchParams();
    if (params.page) searchParams.append('page', params.page.toString());
    if (params.limit) searchParams.append('limit', params.limit.toString());
    if (params.difficulty) searchParams.append('difficulty', params.difficulty);
    if (params.category) searchParams.append('category', params.category);

    const query = searchParams.toString();
    return this.request<PaginatedResponse<Bounty>>(
      `/bounties${query ? `?${query}` : ''}`
    );
  }

  async getBounty(id: string): Promise<Bounty> {
    return this.request<Bounty>(`/bounties/${id}`);
  }

  async createBounty(bounty: {
    title: string;
    description: string;
    budget: number;
    deadline: number;
    category: string;
    tags: string[];
    difficulty: string;
  }): Promise<{ bountyId: string }> {
    return this.request<{ bountyId: string }>('/bounties', {
      method: 'POST',
      body: JSON.stringify({
        creator: 'mobile-user', // Replace with actual user ID
        ...bounty,
      }),
    });
  }

  async applyForBounty(
    bountyId: string,
    application: Omit<BountyApplication, 'bountyId'>
  ): Promise<{ applicationId: string }> {
    return this.request<{ applicationId: string }>(`/bounties/${bountyId}/apply`, {
      method: 'POST',
      body: JSON.stringify(application),
    });
  }

  // ─── Creator Endpoints ─────────────────────────────────────────────────────

  async getCreators(params: {
    page?: number;
    limit?: number;
    discipline?: string;
    search?: string;
  } = {}): Promise<PaginatedResponse<Creator>> {
    const searchParams = new URLSearchParams();
    if (params.page) searchParams.append('page', params.page.toString());
    if (params.limit) searchParams.append('limit', params.limit.toString());
    if (params.discipline) searchParams.append('discipline', params.discipline);
    if (params.search) searchParams.append('search', params.search);

    const query = searchParams.toString();
    return this.request<PaginatedResponse<Creator>>(
      `/creators${query ? `?${query}` : ''}`
    );
  }

  async getCreator(id: string): Promise<Creator> {
    return this.request<Creator>(`/creators/${id}`);
  }

  async getCreatorReputation(id: string): Promise<{
    aggregation: {
      totalReviews: number;
      averageRating: number;
      starCounts: Record<string, number>;
    };
    recentReviews: Review[];
  }> {
    return this.request(`/creators/${id}/reputation`);
  }

  // ─── Review Endpoints ──────────────────────────────────────────────────────

  async submitReview(review: {
    bountyId: string;
    creatorId: string;
    rating: number;
    title: string;
    body: string;
    reviewerName: string;
  }): Promise<{ reviewId: string }> {
    return this.request<{ reviewId: string }>('/reviews', {
      method: 'POST',
      body: JSON.stringify(review),
    });
  }

  async getReviews(params: {
    creatorId?: string;
    page?: number;
    limit?: number;
    sortBy?: 'rating' | 'createdAt';
    sortOrder?: 'asc' | 'desc';
  } = {}): Promise<PaginatedResponse<Review>> {
    const searchParams = new URLSearchParams();
    if (params.creatorId) searchParams.append('creatorId', params.creatorId);
    if (params.page) searchParams.append('page', params.page.toString());
    if (params.limit) searchParams.append('limit', params.limit.toString());
    if (params.sortBy) searchParams.append('sortBy', params.sortBy);
    if (params.sortOrder) searchParams.append('sortOrder', params.sortOrder);

    const query = searchParams.toString();
    return this.request<PaginatedResponse<Review>>(
      `/reviews${query ? `?${query}` : ''}`
    );
  }

  // ─── Escrow Endpoints ──────────────────────────────────────────────────────

  async createEscrow(escrow: {
    bountyId: string;
    payerAddress: string;
    payeeAddress: string;
    amount: number;
    token: string;
  }): Promise<{
    escrowId: string;
    txHash: string;
    operation: string;
    status: string;
  }> {
    return this.request('/escrow/create', {
      method: 'POST',
      body: JSON.stringify(escrow),
    });
  }

  async releaseEscrow(escrowId: string): Promise<{
    txHash: string;
    operation: string;
    status: string;
  }> {
    return this.request(`/escrow/${escrowId}/release`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  async refundEscrow(escrowId: string, authorizerAddress: string): Promise<{
    txHash: string;
    operation: string;
    status: string;
  }> {
    return this.request(`/escrow/${escrowId}/refund`, {
      method: 'POST',
      body: JSON.stringify({ authorizerAddress }),
    });
  }

  // ─── Health Check ──────────────────────────────────────────────────────────

  // ─── Activity / Notification Endpoints ─────────────────────────────────────

  async getActivities(params: {
    limit?: number;
    offset?: number;
  }): Promise<PaginatedResponse<{ id: string; type: string; title: string; body: string; read: boolean; bountyId?: string; applicationId?: string; createdAt: string }>> {
    const query = new URLSearchParams();
    if (params.limit) query.set('limit', String(params.limit));
    if (params.offset) query.set('offset', String(params.offset));

    return this.request(`/notifications?${query.toString()}`);
  }

  async markActivityRead(activityId: string): Promise<void> {
    await this.request(`/notifications/${activityId}/read`, {
      method: 'PATCH',
    });
  }

  async healthCheck(): Promise<{ status: string; service: string; version: string }> {
    const url = `${API_BASE_URL}/health`;
    const response = await fetch(url);
    return response.json();
  }
}

// ─── Export Singleton ─────────────────────────────────────────────────────────

export const apiClient = new ApiClient();
export default apiClient;