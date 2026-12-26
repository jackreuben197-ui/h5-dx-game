import type { ClientState, RoomHost } from './core/types.js';
import type { TableComponents } from './ui/TableComponents.js';
export interface MountOptions {
  host: RoomHost;
  /** Complete visual skin; omitted uses the product default. Independent per mount. */
  skin?: import('./ui/UiSkin.js').UiSkin;
  brand?: string;
  /** UI implementations; omitted uses the existing MX appearance preferences. */
  ui?: import('./ui/TableUiConfig.js').TableUiConfig;
  preferences?: import('./data/TexasGamePersonalSettings.js').TexasGamePersonalSettings;
  /** Minimum foreground loading display; defaults to 0 in all modes. */
  minimumLoadingMs?: number;
  /** Background table warmup may wait for the host's initial route paint. */
  preloadTableResources?: boolean | Promise<boolean>;
  /** Defaults to auto; portrait keeps the host’s portrait-only embedding contract. */
  layout?: 'portrait' | 'auto';
  components?: TableComponents;
  /** Offline demo entry only; no synthetic controls are installed by the H5 host. */
  demoScenarios?: readonly { label: string; run: () => void }[];
  onState?: (state: ClientState) => void;
  onLeave?: () => void;
  onNavigate?: (action: 'report' | 'replay' | 'emoji' | 'effect' | 'voice' | 'camera') => void;
}
