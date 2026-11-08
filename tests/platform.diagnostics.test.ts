// @vitest-environment jsdom
/**
 * Tests for platform and GPU renderer diagnostics telemetry (PLAT-06).
 */

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import {
  getPlatformDiagnostics,
  setMockPlatformDiagnostics,
  fetchDashboardData,
  type PlatformDiagnostics,
  type DashboardData,
} from '../src/storage/dashboard';
import { createHubView, type HubViewOptions } from '../src/ui/hub-view';

describe('Platform & GPU Diagnostics Telemetry (PLAT-06)', () => {
  beforeEach(() => {
    setMockPlatformDiagnostics(undefined);
  });

  afterEach(() => {
    setMockPlatformDiagnostics(undefined);
    vi.restoreAllMocks();
  });

  describe('getPlatformDiagnostics', () => {
    it('queries get_platform_diagnostics via invoke and returns telemetry', async () => {
      const mockDiag: PlatformDiagnostics = {
        os: 'linux',
        wayland_active: true,
        nvidia_detected: true,
        dmabuf_disabled: true,
        explicit_sync_disabled: true,
      };

      const mockInvoke = vi.fn().mockResolvedValue(mockDiag);
      const result = await getPlatformDiagnostics(
        mockInvoke as unknown as typeof import('@tauri-apps/api/core').invoke,
      );

      expect(mockInvoke).toHaveBeenCalledWith('get_platform_diagnostics');
      expect(result).toEqual(mockDiag);
    });

    it('returns null gracefully when invoke fails', async () => {
      const failingInvoke = vi.fn().mockRejectedValue(new Error('Tauri command not found'));
      const result = await getPlatformDiagnostics(
        failingInvoke as unknown as typeof import('@tauri-apps/api/core').invoke,
      );

      expect(result).toBeNull();
    });

    it('honors mock override via setMockPlatformDiagnostics', async () => {
      const mockDiag: PlatformDiagnostics = {
        os: 'android',
        wayland_active: false,
        nvidia_detected: false,
        dmabuf_disabled: false,
        explicit_sync_disabled: false,
      };

      setMockPlatformDiagnostics(mockDiag);
      const result = await getPlatformDiagnostics();
      expect(result).toEqual(mockDiag);
    });
  });

  describe('fetchDashboardData integration', () => {
    it('populates platform diagnostics in aggregate dashboard data', async () => {
      const mockDiag: PlatformDiagnostics = {
        os: 'linux',
        wayland_active: true,
        nvidia_detected: false,
        dmabuf_disabled: false,
        explicit_sync_disabled: false,
      };

      const data = await fetchDashboardData(undefined, mockDiag);
      expect(data.platform).toEqual(mockDiag);
    });

    it('handles null platform diagnostics cleanly in dashboard data', async () => {
      const data = await fetchDashboardData(undefined, null);
      expect(data.platform).toBeNull();
    });
  });

  describe('createHubView platform telemetry rendering', () => {
    function makeDashboardData(platform: PlatformDiagnostics | null): DashboardData {
      return {
        stats: {
          totalSeconds: 600,
          totalWords: 3000,
          averageWpm: 300,
          sessionCount: 2,
          sessions: [],
        },
        peakWpm: 350,
        books: [],
        sync: {
          status: 'idle',
          transportKind: 'local',
          errorSummary: null,
        },
        storage: {
          sessionCount: 2,
          maxSessions: 200,
          bookCount: 0,
          quotaBytes: 1024 * 1024,
          usageBytes: 256 * 1024,
        },
        platform,
      };
    }

    it('renders NVIDIA Wayland guard diagnostics accurately in Graphics card', async () => {
      const data = makeDashboardData({
        os: 'linux',
        wayland_active: true,
        nvidia_detected: true,
        dmabuf_disabled: true,
        explicit_sync_disabled: true,
      });

      const options: HubViewOptions = {
        fetchData: async () => data,
        onSelectBook: vi.fn(),
        onImportFile: vi.fn(),
        onOpenReader: vi.fn(),
        getActiveBookTitle: () => 'Test Book',
      };

      const hub = createHubView(document, options);
      await hub.render();

      const platformCard = hub.element.querySelector('.rsvp-hub-platform-card');
      expect(platformCard).not.toBeNull();
      expect(platformCard?.textContent).toContain('Graphics & Display Engine');
      expect(platformCard?.textContent).toContain('Operating System: Linux');
      expect(platformCard?.textContent).toContain('Display Protocol: Wayland (Native)');
      expect(platformCard?.textContent).toContain('GPU Driver: NVIDIA Proprietary');
      expect(platformCard?.textContent).toContain('DMABUF Hardware Accel: Disabled (Fallback)');
      expect(platformCard?.textContent).toContain('Explicit Sync: Disabled (__NV Guard)');
    });

    it('renders AMD pure-Wayland acceleration diagnostics accurately', async () => {
      const data = makeDashboardData({
        os: 'linux',
        wayland_active: true,
        nvidia_detected: false,
        dmabuf_disabled: false,
        explicit_sync_disabled: false,
      });

      const options: HubViewOptions = {
        fetchData: async () => data,
        onSelectBook: vi.fn(),
        onImportFile: vi.fn(),
        onOpenReader: vi.fn(),
        getActiveBookTitle: () => 'Test Book',
      };

      const hub = createHubView(document, options);
      await hub.render();

      const platformCard = hub.element.querySelector('.rsvp-hub-platform-card');
      expect(platformCard).not.toBeNull();
      expect(platformCard?.textContent).toContain('GPU Driver: AMD / Intel / Standard');
      expect(platformCard?.textContent).toContain('DMABUF Hardware Accel: Enabled (Hardware Accel)');
      expect(platformCard?.textContent).toContain('Explicit Sync: Standard');
    });

    it('renders fallback diagnostics when platform telemetry is null', async () => {
      const data = makeDashboardData(null);

      const options: HubViewOptions = {
        fetchData: async () => data,
        onSelectBook: vi.fn(),
        onImportFile: vi.fn(),
        onOpenReader: vi.fn(),
        getActiveBookTitle: () => 'Test Book',
      };

      const hub = createHubView(document, options);
      await hub.render();

      const platformCard = hub.element.querySelector('.rsvp-hub-platform-card');
      expect(platformCard).not.toBeNull();
      expect(platformCard?.textContent).toContain('Operating System: Native / Standard Platform');
      expect(platformCard?.textContent).toContain('Display Protocol: WebKit / Tauri Engine');
      expect(platformCard?.textContent).toContain('Telemetry: Standalone or Diagnostics Inactive');
    });
  });
});
