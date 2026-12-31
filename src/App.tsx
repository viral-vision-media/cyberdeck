import { lazy, Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { DeckProvider, useDeck } from './context/DeckContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ShellLayout } from './components/ShellLayout';
import { useT } from './lib/i18n';
import { PanicCalculator } from './components/PanicCalculator';

// Lazy-load modules so initial Cyberdeck boot stays lightweight and fast on Android & Linux
const BridgeDeckModule = lazy(() => import('./modules/BridgeDeckModule').then((m) => ({ default: m.BridgeDeckModule })));
const GhostShellModule = lazy(() => import('./modules/GhostShellModule').then((m) => ({ default: m.GhostShellModule })));
const ResearchLabModule = lazy(() => import('./modules/ResearchLabModule').then((m) => ({ default: m.ResearchLabModule })));
const NeuralCopilotModule = lazy(() => import('./modules/NeuralCopilotModule').then((m) => ({ default: m.NeuralCopilotModule })));
const LeadsSheetsModule = lazy(() => import('./modules/LeadsSheetsModule').then((m) => ({ default: m.LeadsSheetsModule })));
const DevForgeModule = lazy(() => import('./modules/DevForgeModule').then((m) => ({ default: m.DevForgeModule })));
const BlackboxVaultModule = lazy(() => import('./modules/BlackboxVaultModule').then((m) => ({ default: m.BlackboxVaultModule })));
const MemoryBankModule = lazy(() => import('./modules/MemoryBankModule').then((m) => ({ default: m.MemoryBankModule })));
const MediaRipperModule = lazy(() => import('./modules/MediaRipperModule').then((m) => ({ default: m.MediaRipperModule })));
const NetrunnerModule = lazy(() => import('./modules/NetrunnerModule').then((m) => ({ default: m.NetrunnerModule })));
const FieldHudModule = lazy(() => import('./modules/FieldHudModule').then((m) => ({ default: m.FieldHudModule })));
const BlackoutCoreModule = lazy(() => import('./modules/BlackoutCoreModule').then((m) => ({ default: m.BlackoutCoreModule })));
const TradeDeckModule = lazy(() => import('./modules/TradeDeckModule').then((m) => ({ default: m.TradeDeckModule })));

function ModuleFallback() {
  const t = useT();
  return (
    <div className="min-h-[260px] flex items-center justify-center text-xs text-[#8B9BB0] gap-2">
      <Loader2 className="w-4 h-4 animate-spin text-[#22D3EE]" />
      {t('loadingModule')}
    </div>
  );
}

function CyberdeckWorkspace() {
  const { activeModule, panicLocked } = useDeck();

  if (panicLocked) {
    return <PanicCalculator />;
  }

  const renderActiveModule = () => {
    switch (activeModule) {
      case 'bridge':
        return <BridgeDeckModule />;
      case 'ghostshell':
        return <GhostShellModule />;
      case 'research':
        return <ResearchLabModule />;
      case 'copilot':
        return <NeuralCopilotModule />;
      case 'leads':
        return <LeadsSheetsModule />;
      case 'forge':
        return <DevForgeModule />;
      case 'blackbox':
        return <BlackboxVaultModule />;
      case 'memory':
        return <MemoryBankModule />;
      case 'media':
        return <MediaRipperModule />;
      case 'netrunner':
        return <NetrunnerModule />;
      case 'field':
        return <FieldHudModule />;
      case 'blackout':
        return <BlackoutCoreModule />;
      case 'tradedeck':
        return <TradeDeckModule />;
      default:
        return <BridgeDeckModule />;
    }
  };

  return (
    <ShellLayout>
      <ErrorBoundary resetKey={activeModule}>
        <Suspense fallback={<ModuleFallback />}>{renderActiveModule()}</Suspense>
      </ErrorBoundary>
    </ShellLayout>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <DeckProvider>
        <CyberdeckWorkspace />
      </DeckProvider>
    </ErrorBoundary>
  );
}
