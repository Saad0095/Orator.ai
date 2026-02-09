
export interface AnalysisSnapshot {
  t: number;
  metrics: {
    pace_wpm: number;
    tone_stability: number; // 0.0 - 1.0
    posture_stability: number; // 0.0 - 1.0
    eye_contact: number; // 0.0 - 1.0
  };
  flags: {
    pace_risk: boolean;
    monotone_risk: boolean;
    posture_risk: boolean;
  };
}

export interface SessionSummary {
  id: string;
  date: string;
  duration: number; // seconds
  metrics: {
    avgPace: number;
    avgEyeContact: number;
    avgTone: number;
  };
  keyTakeaways: string[];
}

export enum AppView {
  DASHBOARD = 'DASHBOARD',
  LIVE_SESSION = 'LIVE_SESSION',
  HISTORY = 'HISTORY',
}

export interface LiveConnectionState {
  isConnected: boolean;
  isStreaming: boolean;
  error: string | null;
}
