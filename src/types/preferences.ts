export interface Preferences {
  criticalCm: number;
  warningCm: number;
  cautionCm: number;
  voiceEnabled: boolean;
  speechRate: number;
  speechVolume: number;
  language: string;
  emergencyPhone: string;
}

export const DEFAULT_PREFERENCES: Preferences = {
  criticalCm: 30,
  warningCm: 80,
  cautionCm: 150,
  voiceEnabled: true,
  speechRate: 1,
  speechVolume: 1,
  language: "en-US",
  emergencyPhone: "",
};
