import { useEffect, useMemo, useRef, useState } from 'react';
import { Flame, Lock, Moon, Plus, Search, Sun, X } from 'lucide-react';
import { useDeck } from '../context/DeckContext';
import { MODULE_REGISTRY } from '../modules/registry';
import { ModuleIcon } from './ModuleIcon';

interface PaletteAction {
  id: string;
  label: string;
  meta: string;
  run: () => void;
  icon: React.ReactNode;
}

export function CommandPalette() {
  const {
    commandOpen,
    setCommandOpen,
    setActiveModule,
    tabs,
    setActiveTabId,
    openTab,
    oledMode,
    toggleOledMode,
    triggerPanicLock,
    lockVault,
    vaultUnlocked,
  } = useDeck();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (commandOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [commandOpen]);

  const actions = useMemo<PaletteAction[]>(() => {
    const items: PaletteAction[] = MODULE_REGISTRY.map((m) => ({
      id: `mod-${m.id}`,
      label: m.label,
      meta: `${m.group} · Alt+${m.shortcut}`,
      icon: <ModuleIcon id={m.id} className="w-4 h-4 text-[#22D3EE]" />,
      run: () => setActiveModule(m.id),
    }));

    items.push(
      {
        id: 'act-burner',
        label: 'New Burner Tab',
        meta: 'GhostShell · Wipes on close',
        icon: <Flame className="w-4 h-4 text-[#EF4444]" />,
        run: () => openTab('Burner', { burner: true, title: 'Burner Session', url: 'https://duckduckgo.com' }),
      },
      {
        id: 'act-newtab',
        label: 'New Gmail 1 Tab',
        meta: 'GhostShell · G1 Container',
        icon: <Plus className="w-4 h-4 text-[#22D3EE]" />,
        run: () => openTab('G1', { title: 'Gmail 1', url: 'https://mail.google.com' }),
      },
      {
        id: 'act-oled',
        label: oledMode ? 'Disable Pure OLED Mode' : 'Enable Pure OLED Mode',
        meta: 'Display · #000000 background',
        icon: oledMode ? <Sun className="w-4 h-4 text-[#F59E0B]" /> : <Moon className="w-4 h-4 text-[#8B9BB0]" />,
        run: toggleOledMode,
      },
      {
        id: 'act-panic',
        label: 'Engage Panic Lock Disguise',
        meta: 'Security · Ctrl+Shift+L',
        icon: <Lock className="w-4 h-4 text-[#EF4444]" />,
        run: triggerPanicLock,
      }
    );

    if (vaultUnlocked) {
      items.push({
        id: 'act-lockvault',
        label: 'Lock Blackbox Vault',
        meta: 'Security · Wipe key from RAM',
        icon: <Lock className="w-4 h-4 text-[#F59E0B]" />,
        run: lockVault,
      });
    }

    tabs.forEach((tab) => {
      items.push({
        id: `tab-${tab.id}`,
        label: `Switch to ${tab.title}`,
        meta: `${tab.containerId} · ${tab.url}`,
        icon: <ModuleIcon id="ghostshell" className="w-4 h-4 text-[#8B9BB0]" />,
        run: () => {
          setActiveTabId(tab.id);
          setActiveModule('ghostshell');
        },
      });
    });

    return items;
  }, [lockVault, oledMode, openTab, setActiveModule, setActiveTabId, tabs, toggleOledMode, triggerPanicLock, vaultUnlocked]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter((a) => a.label.toLowerCase().includes(q) || a.meta.toLowerCase().includes(q));
  }, [actions, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!commandOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => (filtered.length ? (i + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === 'Enter' && filtered[selectedIndex]) {
      e.preventDefault();
      filtered[selectedIndex].run();
      setCommandOpen(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-start justify-center pt-[12vh] px-4"
      onClick={() => setCommandOpen(false)}
    >
      <div
        className="w-full max-w-xl bg-[#0D1117] border border-[#2B384D] rounded-xl overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[#1E2736]">
          <Search className="w-4 h-4 text-[#8B9BB0] shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Jump to module, tab, or action..."
            className="flex-1 bg-transparent text-sm text-[#E6EDF3] placeholder:text-[#5C6B80] outline-none"
          />
          <button
            type="button"
            onClick={() => setCommandOpen(false)}
            className="p-1 text-[#8B9BB0] hover:text-white rounded-md"
            aria-label="Close command palette"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[380px] overflow-y-auto py-1.5">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-[#5C6B80]">No matching commands.</div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  item.run();
                  setCommandOpen(false);
                }}
                onMouseEnter={() => setSelectedIndex(idx)}
                className={`w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors ${
                  idx === selectedIndex ? 'bg-[#18202C] text-white' : 'text-[#C9D4E0] hover:bg-[#131922]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="shrink-0">{item.icon}</span>
                  <span className="text-sm font-medium truncate">{item.label}</span>
                </div>
                <span className="text-xs font-mono text-[#5C6B80] whitespace-nowrap shrink-0">{item.meta}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
