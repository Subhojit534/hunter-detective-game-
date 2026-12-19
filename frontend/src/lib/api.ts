import type {
  AnalyticsPayload,
  CaseDetail,
  CaseSummaryItem,
  ConflictFlag,
  HealthStatus,
  JobProgressEvent,
  MissionStep,
  StudyLessonDetail,
  StudyLessonSummary,
  UserCaseVerdict,
  UserProfile,
  UserSettings,
  VerdictStatus,
} from '../types';
import { isSupabaseConfigured, supabase } from './supabase';

export type ExportFormat = 'pdf' | 'docx' | 'xlsx' | 'csv' | 'md';

export const API_BASE_URL: string = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ||
  (import.meta.env.DEV ? '' : 'http://localhost:8000')
).replace(/\/+$/, '');

async function getBearerHeaders(): Promise<Record<string, string>> {
  if (!isSupabaseConfigured || !supabase) return {};
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

export function applyAccessibilityClasses(settings?: Partial<UserSettings> | null): void {
  if (typeof document === 'undefined' || !settings) return;
  const root = document.documentElement;
  if (typeof settings.comfort_font === 'boolean') {
    root.classList.toggle('comfort-font', settings.comfort_font);
  }
  if (typeof settings.reduced_motion === 'boolean') {
    root.classList.toggle('reduced-motion', settings.reduced_motion);
  }
}

function notifyProfileUpdate(profile?: UserProfile | null): void {
  if (!profile || typeof window === 'undefined') return;
  applyAccessibilityClasses(profile.settings);
  window.dispatchEvent(new CustomEvent<UserProfile>('ch:profile-updated', { detail: profile }));
}

async function request<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const authHeaders = await getBearerHeaders();
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;

  const headers: Record<string, string> = {
    ...authHeaders,
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...((options.headers as Record<string, string> | undefined) || {}),
  };

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    let errorDetail = `Request failed (${response.status})`;
    try {
      const errBody = await response.json();
      if (typeof errBody?.detail === 'string') {
        errorDetail = errBody.detail;
      } else if (typeof errBody?.message === 'string') {
        errorDetail = errBody.message;
      } else if (errBody?.detail) {
        errorDetail = JSON.stringify(errBody.detail);
      }
    } catch {
      // Fall back to HTTP status text
      if (response.statusText) {
        errorDetail = `${response.status}: ${response.statusText}`;
      }
    }
    throw new Error(errorDetail);
  }

  return (await response.json()) as T;
}

export const api = {
  async getHealth(): Promise<HealthStatus> {
    return request<HealthStatus>('/api/health');
  },

  async listCases(): Promise<CaseSummaryItem[]> {
    const res = await request<{ cases?: CaseSummaryItem[] } | CaseSummaryItem[]>('/api/cases');
    return Array.isArray(res) ? res : res.cases ?? [];
  },

  async getCase(caseId: string): Promise<CaseDetail> {
    return request<CaseDetail>(`/api/cases/${encodeURIComponent(caseId)}`);
  },

  async uploadCaseFiles(
    title: string,
    files: File[],
    subtitle?: string
  ): Promise<{ job_id: string; case_id: string; status: string }> {
    const formData = new FormData();
    if (title.trim()) {
      formData.append('title', title.trim());
    }
    if (subtitle && subtitle.trim()) {
      formData.append('subtitle', subtitle.trim());
    }
    for (const file of files) {
      formData.append('files', file);
    }
    return request<{ job_id: string; case_id: string; status: string }>('/api/jobs/analyze', {
      method: 'POST',
      body: formData,
    });
  },

  async loadSampleCase(
    sampleKey: 'warehouse' | 'insurance' | 'clean'
  ): Promise<{ job_id: string; case_id: string; status: string }> {
    const formData = new FormData();
    formData.append('sample_key', sampleKey);
    return request<{ job_id: string; case_id: string; status: string }>('/api/jobs/analyze', {
      method: 'POST',
      body: formData,
    });
  },

  async analyzePastedText(payload: {
    title: string;
    subtitle?: string;
    documents: { filename: string; content: string; role?: string }[];
  }): Promise<{ job_id: string; case_id: string; status: string }> {
    const body = {
      title: payload.title?.trim() || 'Custom Case',
      ...(payload.subtitle?.trim() ? { subtitle: payload.subtitle.trim() } : {}),
      documents: payload.documents,
    };
    return request<{ job_id: string; case_id: string; status: string }>(
      '/api/jobs/analyze-text',
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    );
  },

  subscribeJobStream(
    jobId: string,
    onEvent: (ev: JobProgressEvent) => void,
    onError?: (err: Event) => void
  ): () => void {
    const url = `${API_BASE_URL}/api/jobs/${encodeURIComponent(jobId)}/stream`;
    const es = new EventSource(url);
    let closed = false;

    const cleanup = () => {
      if (!closed) {
        closed = true;
        es.close();
      }
    };

    const handleEvent = (raw: MessageEvent) => {
      if (closed || !raw.data) return;
      try {
        const parsed = JSON.parse(raw.data) as JobProgressEvent;
        onEvent(parsed);
        if (parsed.stage === 'completed' || parsed.stage === 'error') {
          cleanup();
        }
      } catch {
        // Ignore non-JSON heartbeat comments
      }
    };

    es.onmessage = handleEvent;
    for (const eventName of ['progress', 'update', 'stage', 'completed']) {
      es.addEventListener(eventName, handleEvent as EventListener);
    }

    es.onerror = (err: Event) => {
      if (closed) return;
      if (onError) {
        onError(err);
      }
      if (es.readyState === EventSource.CLOSED) {
        cleanup();
      }
    };

    return cleanup;
  },

  async submitStepAnswer(
    caseId: string,
    stepOrder: number,
    selectedOptionId: string
  ): Promise<{
    correct: boolean;
    xp_awarded: number;
    explanation: string;
    step: MissionStep;
    profile: UserProfile;
  }> {
    const res = await request<{
      correct: boolean;
      xp_awarded: number;
      explanation: string;
      step: MissionStep;
      profile: UserProfile;
    }>(`/api/cases/${encodeURIComponent(caseId)}/steps/${stepOrder}/answer`, {
      method: 'POST',
      body: JSON.stringify({ selected_option_id: selectedOptionId }),
    });
    notifyProfileUpdate(res.profile);
    return res;
  },

  async submitUserVerdict(
    caseId: string,
    flaggedConflictIds: string[],
    investigatorNote: string
  ): Promise<{
    user_verdict: UserCaseVerdict;
    agreement_score: number;
    xp_awarded: number;
    case: CaseDetail;
  }> {
    return request<{
      user_verdict: UserCaseVerdict;
      agreement_score: number;
      xp_awarded: number;
      case: CaseDetail;
    }>(`/api/cases/${encodeURIComponent(caseId)}/verdict`, {
      method: 'POST',
      body: JSON.stringify({
        flagged_conflict_ids: flaggedConflictIds,
        investigator_note: investigatorNote,
      }),
    });
  },

  async reviewConflict(
    caseId: string,
    conflictId: string,
    verdict: VerdictStatus,
    reviewerNote: string
  ): Promise<{ conflict: ConflictFlag }> {
    return request<{ conflict: ConflictFlag }>(
      `/api/cases/${encodeURIComponent(caseId)}/conflicts/${encodeURIComponent(conflictId)}/review`,
      {
        method: 'POST',
        body: JSON.stringify({
          verdict,
          reviewer_note: reviewerNote,
        }),
      }
    );
  },

  async deleteCase(caseId: string): Promise<{ deleted: boolean }> {
    return request<{ deleted: boolean }>(`/api/cases/${encodeURIComponent(caseId)}`, {
      method: 'DELETE',
    });
  },

  getExportUrl(caseId: string, format: ExportFormat = 'pdf'): string {
    return `${API_BASE_URL}/api/cases/${encodeURIComponent(caseId)}/export?format=${format}`;
  },

  async downloadCaseReport(caseId: string, format: ExportFormat = 'pdf'): Promise<void> {
    const authHeaders = await getBearerHeaders();
    const response = await fetch(this.getExportUrl(caseId, format), {
      method: 'GET',
      headers: authHeaders,
    });

    if (!response.ok) {
      let errorDetail = `Failed to download report (${response.status})`;
      try {
        const errBody = await response.json();
        if (typeof errBody?.detail === 'string') {
          errorDetail = errBody.detail;
        } else if (typeof errBody?.message === 'string') {
          errorDetail = errBody.message;
        } else if (errBody?.detail) {
          errorDetail = JSON.stringify(errBody.detail);
        }
      } catch {
        if (response.statusText) {
          errorDetail = `${response.status}: ${response.statusText}`;
        }
      }
      throw new Error(errorDetail);
    }

    const blob = await response.blob();
    const disposition = response.headers.get('Content-Disposition') || '';
    let filename = `case_${caseId}_audit.${format}`;
    const utf8Match = disposition.match(/filename\*=UTF-8''([^;\n]+)/i);
    const quotedMatch = disposition.match(/filename="([^"]+)"/i);
    const plainMatch = disposition.match(/filename=([^;\n]+)/i);
    if (utf8Match?.[1]) {
      try {
        filename = decodeURIComponent(utf8Match[1].trim());
      } catch {
        filename = utf8Match[1].trim();
      }
    } else if (quotedMatch?.[1]) {
      filename = quotedMatch[1].trim();
    } else if (plainMatch?.[1]) {
      filename = plainMatch[1].trim();
    }

    const objectUrl = URL.createObjectURL(blob);
    try {
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } finally {
      window.setTimeout(() => {
        URL.revokeObjectURL(objectUrl);
      }, 1000);
    }
  },

  async listStudyLessons(): Promise<StudyLessonSummary[]> {
    const res = await request<{ lessons?: StudyLessonSummary[] } | StudyLessonSummary[]>(
      '/api/study/lessons'
    );
    return Array.isArray(res) ? res : res.lessons ?? [];
  },

  async getStudyLesson(lessonId: string): Promise<StudyLessonDetail> {
    return request<StudyLessonDetail>(`/api/study/lessons/${encodeURIComponent(lessonId)}`);
  },

  async completeStudyLesson(
    lessonId: string,
    score: number,
    total: number
  ): Promise<{ xp_earned: number; lesson_id: string; profile: UserProfile }> {
    const res = await request<{ xp_earned: number; lesson_id: string; profile: UserProfile }>(
      `/api/study/lessons/${encodeURIComponent(lessonId)}/complete`,
      {
        method: 'POST',
        body: JSON.stringify({ score, total }),
      }
    );
    notifyProfileUpdate(res.profile);
    return res;
  },

  async getProfile(): Promise<UserProfile> {
    const profile = await request<UserProfile>('/api/profile');
    notifyProfileUpdate(profile);
    return profile;
  },

  async updateSettings(
    patch: Partial<UserSettings> & { display_name?: string }
  ): Promise<UserProfile> {
    const profile = await request<UserProfile>('/api/profile/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    notifyProfileUpdate(profile);
    return profile;
  },

  async getAnalytics(): Promise<AnalyticsPayload> {
    return request<AnalyticsPayload>('/api/analytics');
  },

  async synthesizeVoice(
    text: string,
    role?: string
  ): Promise<{ available: boolean; audio_url: string | null; fallback_text: string }> {
    return request<{ available: boolean; audio_url: string | null; fallback_text: string }>(
      '/api/voice/synthesize',
      {
        method: 'POST',
        body: JSON.stringify({ text, role: role || 'narrator' }),
      }
    );
  },
};
