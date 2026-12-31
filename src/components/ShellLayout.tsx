import { lazy, Suspense, useEffect, useState } from 'react';
import {
  ClipboardList,
  Lock,
  Menu,
  Moon,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { useDeck } from '../context/DeckContext';
import { MODULE_MAP, MODULE_REGISTRY } from '../modules/registry';
import { ModuleIcon } from './ModuleIcon';
import { LANGUAGES, applyDocumentAttributes, getLanguageCode, setLanguage, useT, type I18nKey } from '../lib/i18n';
import type { ModuleId } from '../types/cyberdeck';

const CommandPalette = lazy(() => import('./CommandPalette').then((m) => ({ default: m.CommandPalette })));
const ClipEdgeDrawer = lazy(() => import('./ClipEdgeDrawer').then((m) => ({ default: m.ClipEdgeDrawer })));

const MOBILE_PRIMARY_TABS: ModuleId[] = ['bridge', 'ghostshell', 'copilot', 'blackbox', 'netrunner'];

export function ShellLayout({ children }: { children: React.ReactNode }) {
  const {
    activeModule,
    setActiveModule,
    commandOpen,
    setCommandOpen,
    clipDrawerOpen,
    setClipDrawerOpen,
    clips,
    oledMode,
    toggleOledMode,
    triggerPanicLock,
    vaultUnlocked,
    toasts,
    dismissToast,
  } = useDeck();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const currentMeta = MODULE_MAP[activeModule];
  const t = useT();
  const labelOf = (id: ModuleId) => t(id as I18nKey);
  const descriptionOf = (id: ModuleId) => t(`d_${id}` as I18nKey);
  const groupLabel = (g: 'Core' | 'Security' | 'Utilities' | 'Trading') => t(g.toLowerCase() as I18nKey);
  useEffect(() => {
    applyDocumentAttributes();
  }, []);
  const groups: Array<'Core' | 'Security' | 'Utilities' | 'Trading'> = ['Core', 'Trading', 'Security', 'Utilities'];

  return (
    <div className="min-h-screen w-full flex deck-grid-bg text-[#E6EDF3]">
      {/* Desktop Left Navigation Rail */}
      <aside className="hidden lg:flex flex-col w-60 shrink-0 bg-[#0A0E14] border-r border-[#1E2736] sticky top-0 h-screen">
        <div className="h-14 px-5 flex items-center justify-between border-b border-[#1E2736]">
          <button
            type="button"
            onClick={() => setActiveModule('bridge')}
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 flex items-center gap-2.5"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <rect x="2" y="3" width="20" height="18" rx="3" stroke="#22D3EE" strokeWidth="1.8" />
              <path d="M7 9L10.5 12L7 15" stroke="#22D3EE" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M12.5 15H17" stroke="#E6EDF3" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
            Cyberdeck
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {groups.map((group) => (
            <div key={group}>
              <div className="px-2.5 mb-1.5 text-[11px] font-medium text-[#5C6B80]">{groupLabel(group)}</div>
              <div className="space-y-0.5">
                {MODULE_REGISTRY.filter((m) => m.group === group).map((mod) => {
                  const active = activeModule === mod.id;
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => setActiveModule(mod.id)}
                      className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-sm transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#131D29] text-[#22D3EE] font-medium'
                          : 'text-[#9BA8BA] hover:bg-[#111722] hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <ModuleIcon id={mod.id} className="w-4 h-4 shrink-0" />
                        <span className="truncate">{labelOf(mod.id)}</span>
                      </span>
                      {mod.id === 'memory' && clips.length > 0 && (
                        <span className="text-[11px] font-mono tabular-nums text-[#5C6B80]">{clips.length}</span>
                      )}
                      {mod.id === 'blackbox' && (
                        <span
                          className={`text-[10px] font-mono ${
                            vaultUnlocked ? 'text-[#10B981]' : 'text-[#5C6B80]'
                          }`}
                        >
                          {vaultUnlocked ? 'Open' : 'Lock'}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-[#1E2736] space-y-2">
          <button
            type="button"
            onClick={() => setCommandOpen(true)}
            className="w-full flex items-center justify-between px-3 py-2 text-xs text-[#8B9BB0] bg-[#0D1117] border border-[#1E2736] rounded-lg hover:text-white hover:border-[#2B384D] transition-colors"
          >
            <span className="flex items-center gap-2">
              <Search className="w-3.5 h-3.5" />
              {t('commandPalette')}
            </span>
            <span className="font-mono text-[10px] text-[#5C6B80]">Ctrl K</span>
          </button>

          <button
            type="button"
            onClick={triggerPanicLock}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[#FCA5A5] bg-[#1D1215] border border-[#3B1D22] rounded-lg hover:bg-[#2A161A] transition-colors"
          >
            <Lock className="w-3.5 h-3.5" />
            {t('panicLock')}
          </button>
          <label className="block text-[10px] font-medium text-[#5C6B80]" htmlFor="cyberdeck-language">
            {t('language')}
          </label>
          <select
            id="cyberdeck-language"
            value={getLanguageCode()}
            onChange={(e) => setLanguage(e.target.value)}
            className="w-full h-8 px-2 text-xs text-[#C9D4E0] bg-[#0D1117] border border-[#1E2736] rounded-lg outline-none focus:border-[#22D3EE]"
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Compact Top Header */}
        <header className="sticky top-0 z-30 h-14 px-4 lg:px-6 bg-[#0A0E14]/90 backdrop-blur-md border-b border-[#1E2736] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center -ml-2 text-[#9BA8BA] hover:text-white rounded-lg"
              aria-label="Open modules menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="font-display text-base lg:text-lg font-semibold text-white truncate">
              {labelOf(activeModule)}
            </h1>
            <span className="hidden md:inline text-xs text-[#5C6B80] truncate">{descriptionOf(activeModule)}</span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="h-9 px-2.5 flex items-center gap-1.5 text-xs text-[#9BA8BA] hover:text-white bg-[#111722] border border-[#1E2736] rounded-lg transition-colors whitespace-nowrap shrink-0"
              aria-label="Open command palette"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('search')}</span>
            </button>
            <button
              type="button"
              onClick={() => setClipDrawerOpen(!clipDrawerOpen)}
              className={`h-9 px-2.5 flex items-center gap-1.5 text-xs border rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                clipDrawerOpen
                  ? 'bg-[#132230] border-[#22D3EE] text-[#22D3EE]'
                  : 'bg-[#111722] border-[#1E2736] text-[#9BA8BA] hover:text-white'
              }`}
              aria-label="Toggle Memory Bank drawer"
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('clips')}</span>
              <span className="font-mono text-[11px] tabular-nums">{clips.length}</span>
            </button>
            <button
              type="button"
              onClick={toggleOledMode}
              className="h-9 w-9 flex items-center justify-center text-[#9BA8BA] hover:text-white bg-[#111722] border border-[#1E2736] rounded-lg transition-colors shrink-0"
              title={oledMode ? 'Switch to Obsidian dark' : 'Switch to Pure OLED black'}
              aria-label="Toggle OLED Night Vision"
            >
              {oledMode ? <Sun className="w-3.5 h-3.5 text-[#F59E0B]" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={triggerPanicLock}
              className="lg:hidden h-9 w-9 flex items-center justify-center text-[#FCA5A5] bg-[#1D1215] border border-[#3B1D22] rounded-lg shrink-0"
              title="Panic Lock"
              aria-label="Panic Lock"
            >
              <Lock className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        {/* Scrollable Workspace Viewport */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 lg:px-6 py-5 pb-24 lg:pb-8">
          {children}
        </main>
      </div>

      {/* Mobile Floating Glass Bottom Dock (compact thumb zone) */}
      <nav
        aria-label="Primary modules"
        className="lg:hidden fixed bottom-3 left-3 right-3 z-30 pb-safe pointer-events-none"
      >
        <div className="pointer-events-auto mx-auto max-w-md bg-[#0D1117]/92 backdrop-blur-xl border border-[#243044] rounded-2xl shadow-[0_12px_36px_rgba(0,0,0,0.65)] px-1.5 py-1.5 grid grid-cols-5 gap-1">
          {MOBILE_PRIMARY_TABS.map((id) => {
            const mod = MODULE_MAP[id];
            const active = activeModule === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveModule(id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 py-2 rounded-xl transition-all duration-150 active:scale-95 ${
                  active
                    ? 'bg-[#142534] text-[#22D3EE]'
                    : 'text-[#8B9BB0] hover:text-white hover:bg-[#131922]'
                }`}
              >
                {active && (
                  <span className="absolute top-0 left-1/2 -translate-x-1/2 w-5 h-[2px] rounded-full bg-[#22D3EE]" aria-hidden="true" />
                )}
                <ModuleIcon id={id} className="w-[18px] h-[18px]" />
                <span className="text-[10px] font-medium whitespace-nowrap">{mod.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Mobile All-Modules Sheet */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="absolute inset-0 bg-black/70" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative z-10 w-72 max-w-[85vw] h-full bg-[#0A0E14] border-r border-[#1E2736] flex flex-col">
            <div className="h-14 px-4 flex items-center justify-between border-b border-[#1E2736]">
              <span className="font-display font-bold text-white">Cyberdeck Modules</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 text-[#8B9BB0] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-1">
              {MODULE_REGISTRY.map((mod) => {
                const active = activeModule === mod.id;
                return (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() => {
                      setActiveModule(mod.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg text-left transition-colors ${
                      active ? 'bg-[#131D29] text-[#22D3EE]' : 'text-[#C9D4E0] hover:bg-[#111722]'
                    }`}
                  >
                    <ModuleIcon id={mod.id} className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium">{labelOf(mod.id)}</div>
                      <div className="text-xs text-[#5C6B80] truncate">{descriptionOf(mod.id)}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Global Overlays (lazy-mounted on demand to keep startup RAM low) */}
      {commandOpen && (
        <Suspense fallback={null}>
          <CommandPalette />
        </Suspense>
      )}
      {clipDrawerOpen && (
        <Suspense fallback={null}>
          <ClipEdgeDrawer />
        </Suspense>
      )}

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div className="fixed bottom-20 lg:bottom-5 right-4 z-50 flex flex-col gap-2 max-w-xs w-full pointer-events-none">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`pointer-events-auto flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border text-xs bg-[#0D1117]/95 backdrop-blur-sm shadow-xl ${
                t.tone === 'success'
                  ? 'border-[#10B981]/40 text-[#A7F3D0]'
                  : t.tone === 'warn'
                  ? 'border-[#F59E0B]/40 text-[#FDE68A]'
                  : t.tone === 'error'
                  ? 'border-[#EF4444]/40 text-[#FECACA]'
                  : 'border-[#2B384D] text-[#E6EDF3]'
              }`}
            >
              <span>{t.message}</span>
              <button type="button" onClick={() => dismissToast(t.id)} className="text-[#5C6B80] hover:text-white">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
