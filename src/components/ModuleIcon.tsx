import {
  Activity,
  BookOpen,
  Bot,
  ClipboardList,
  Download,
  Globe,
  HardDrive,
  LayoutGrid,
  Shield,
  Table2,
  Terminal,
  TrendingUp,
  Wrench,
} from 'lucide-react';
import type { ModuleId } from '../types/cyberdeck';

export function ModuleIcon({ id, className = 'w-4 h-4' }: { id: ModuleId; className?: string }) {
  switch (id) {
    case 'bridge':
      return <LayoutGrid className={className} />;
    case 'ghostshell':
      return <Globe className={className} />;
    case 'research':
      return <BookOpen className={className} />;
    case 'copilot':
      return <Bot className={className} />;
    case 'leads':
      return <Table2 className={className} />;
    case 'forge':
      return <Wrench className={className} />;
    case 'blackbox':
      return <Shield className={className} />;
    case 'netrunner':
      return <Terminal className={className} />;
    case 'memory':
      return <ClipboardList className={className} />;
    case 'media':
      return <Download className={className} />;
    case 'field':
      return <Activity className={className} />;
    case 'blackout':
      return <HardDrive className={className} />;
    case 'tradedeck':
      return <TrendingUp className={className} />;
  }
}
