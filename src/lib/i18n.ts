// Interface languages for Cyberdeck.
//
// Scope (honest): the navigation shell, module names/descriptions and the most-used
// controls are translated; module-internal text is still English and translations can
// be added over time. The selected language is also sent to the AI so replies come in it.
// `dir` switches the document to right-to-left where applicable.

import { useSyncExternalStore } from 'react';

export interface Language {
  code: string;
  label: string;
  dir: 'ltr' | 'rtl';
  /** Name used when instructing the AI which language to answer in. */
  aiName: string;
}

export const LANGUAGES: Language[] = [
  { code: 'en', label: 'English', dir: 'ltr', aiName: 'English' },
  { code: 'es', label: 'Español', dir: 'ltr', aiName: 'Spanish' },
  { code: 'fr', label: 'Français', dir: 'ltr', aiName: 'French' },
  { code: 'de', label: 'Deutsch', dir: 'ltr', aiName: 'German' },
  { code: 'pt', label: 'Português', dir: 'ltr', aiName: 'Portuguese' },
  { code: 'ru', label: 'Русский', dir: 'ltr', aiName: 'Russian' },
  { code: 'ar', label: 'العربية', dir: 'rtl', aiName: 'Arabic' },
  { code: 'hi', label: 'हिन्दी', dir: 'ltr', aiName: 'Hindi' },
  { code: 'bn', label: 'বাংলা', dir: 'ltr', aiName: 'Bengali' },
  { code: 'zh', label: '中文（简体）', dir: 'ltr', aiName: 'Simplified Chinese' },
  { code: 'ja', label: '日本語', dir: 'ltr', aiName: 'Japanese' },
  { code: 'ko', label: '한국어', dir: 'ltr', aiName: 'Korean' },
  { code: 'id', label: 'Bahasa Indonesia', dir: 'ltr', aiName: 'Indonesian' },
];

type Dict = Record<string, string>;

const KEYS = [
  'core', 'security', 'utilities', 'trading',
  'bridge', 'ghostshell', 'research', 'copilot', 'leads', 'forge', 'blackbox', 'netrunner', 'memory', 'media', 'field', 'blackout', 'tradedeck',
  'd_bridge', 'd_ghostshell', 'd_research', 'd_copilot', 'd_leads', 'd_forge', 'd_blackbox', 'd_netrunner', 'd_memory', 'd_media', 'd_field', 'd_blackout', 'd_tradedeck',
  'search', 'commandPalette', 'clips', 'panicLock', 'burnerTab', 'pauseAgents', 'modules', 'loadingModule',
  'browser', 'history', 'downloads', 'extensions', 'settings', 'profiles', 'bookmarks', 'blocklist', 'split', 'session', 'vault', 'aiPanel',
  'live', 'lite', 'direct', 'home', 'reader', 'links', 'social', 'notes', 'go', 'clone', 'audit', 'rip', 'back', 'forward', 'reload',
  'findInPage', 'print', 'devTools', 'newTab', 'newAccount', 'openExternal', 'translate', 'summarize', 'cancel', 'copy', 'language',
] as const;
export type I18nKey = (typeof KEYS)[number];
export const I18N_KEYS: readonly string[] = KEYS;

const DICTIONARIES: Record<string, Dict> = {
  en: {
    core: 'Core', security: 'Security', utilities: 'Utilities', trading: 'Trading',
    bridge: 'Bridge Deck', ghostshell: 'GhostShell', research: 'Research Lab', copilot: 'Neural Co-Pilot', leads: 'Leads & Sheets', forge: 'Dev Forge', blackbox: 'Blackbox Vault', netrunner: 'Netrunner Suite', memory: 'Memory Bank', media: 'Media Ripper', field: 'Field HUD', blackout: 'Blackout Core', tradedeck: 'Trade Deck',
    d_bridge: 'Tab matrix, macros and system controls', d_ghostshell: 'Multi-account container browsing and bookmarks', d_research: 'Page scraper, batch extractor and AI synthesis', d_copilot: 'Parallel AI lanes, summarizer, briefing and code helper', d_leads: 'AI contact extractor, editable sheet, CSV and Markdown export', d_forge: 'JWT decoder, hashes, JSON, regex and chmod tools', d_blackbox: 'AES-256 encrypted logins, API keys, 2FA and notes', d_netrunner: 'DNS lookups, header audits, LAN map and CyberShell', d_memory: 'Rolling 20-clip clipboard with 60s auto-wipe', d_media: 'yt-dlp and FFmpeg pipeline builder for Linux and Termux', d_field: 'Live device telemetry, audio spectrum and optic scanner', d_blackout: 'Offline reference archive and .deck backups', d_tradedeck: 'MT5 and paper trading with AI-reviewed technical analysis',
    search: 'Search', commandPalette: 'Command Palette', clips: 'Clips', panicLock: 'Panic Lock', burnerTab: 'Burner Tab', pauseAgents: 'Pause Agents', modules: 'Modules', loadingModule: 'Loading module…',
    browser: 'Browser', history: 'History', downloads: 'Downloads', extensions: 'Extensions', settings: 'Settings', profiles: 'Profiles', bookmarks: 'Bookmarks', blocklist: 'Blocklist', split: 'Split', session: 'Session', vault: 'Vault', aiPanel: 'AI Panel',
    live: 'Live', lite: 'Lite', direct: 'Direct', home: 'Home', reader: 'Reader', links: 'Links', social: 'Social', notes: 'Notes & JS', go: 'Go', clone: 'Clone', audit: 'Audit', rip: 'Rip', back: 'Back', forward: 'Forward', reload: 'Reload',
    findInPage: 'Find in page', print: 'Print', devTools: 'DevTools', newTab: 'New Tab', newAccount: 'New Account', openExternal: 'Open externally', translate: 'Translate', summarize: 'Summarize', cancel: 'Cancel', copy: 'Copy', language: 'Language',
  },
  es: {
    core: 'Principal', security: 'Seguridad', utilities: 'Utilidades', trading: 'Trading',
    bridge: 'Puente de Mando', ghostshell: 'GhostShell', research: 'Laboratorio', copilot: 'Co-Piloto Neural', leads: 'Contactos y Hojas', forge: 'Forja Dev', blackbox: 'Caja Negra', netrunner: 'Suite Netrunner', memory: 'Banco de Memoria', media: 'Extractor Multimedia', field: 'HUD de Campo', blackout: 'Núcleo Blackout', tradedeck: 'Cabina de Trading',
    d_bridge: 'Matriz de pestañas, macros y controles del sistema', d_ghostshell: 'Navegación con contenedores multi-cuenta y marcadores', d_research: 'Extractor de páginas, procesamiento por lotes y síntesis con IA', d_copilot: 'Carriles de IA en paralelo, resúmenes, informe diario y ayuda de código', d_leads: 'Extractor de contactos con IA, hoja editable, exportación CSV y Markdown', d_forge: 'Decodificador JWT, hashes, JSON, regex y chmod', d_blackbox: 'Contraseñas, claves API, 2FA y notas cifradas con AES-256', d_netrunner: 'Consultas DNS, auditoría de cabeceras, mapa LAN y CyberShell', d_memory: 'Portapapeles de 20 clips con borrado automático en 60 s', d_media: 'Constructor de pipelines yt-dlp y FFmpeg para Linux y Termux', d_field: 'Telemetría del dispositivo, espectro de audio y escáner óptico', d_blackout: 'Archivo de referencia sin conexión y copias .deck', d_tradedeck: 'Trading con MT5 y simulado con análisis técnico revisado por IA',
    search: 'Buscar', commandPalette: 'Paleta de comandos', clips: 'Clips', panicLock: 'Bloqueo de pánico', burnerTab: 'Pestaña desechable', pauseAgents: 'Pausar agentes', modules: 'Módulos', loadingModule: 'Cargando módulo…',
    browser: 'Navegador', history: 'Historial', downloads: 'Descargas', extensions: 'Extensiones', settings: 'Ajustes', profiles: 'Perfiles', bookmarks: 'Marcadores', blocklist: 'Lista de bloqueo', split: 'Dividir', session: 'Sesión', vault: 'Bóveda', aiPanel: 'Panel de IA',
    live: 'En vivo', lite: 'Ligero', direct: 'Directo', home: 'Inicio', reader: 'Lector', links: 'Enlaces', social: 'Social', notes: 'Notas y JS', go: 'Ir', clone: 'Clonar', audit: 'Auditar', rip: 'Extraer', back: 'Atrás', forward: 'Adelante', reload: 'Recargar',
    findInPage: 'Buscar en la página', print: 'Imprimir', devTools: 'Herramientas', newTab: 'Nueva pestaña', newAccount: 'Nueva cuenta', openExternal: 'Abrir externamente', translate: 'Traducir', summarize: 'Resumir', cancel: 'Cancelar', copy: 'Copiar', language: 'Idioma',
  },
  fr: {
    core: 'Principal', security: 'Sécurité', utilities: 'Utilitaires', trading: 'Trading',
    bridge: 'Pont de Commande', ghostshell: 'GhostShell', research: 'Laboratoire', copilot: 'Co-Pilote Neural', leads: 'Contacts et Feuilles', forge: 'Forge Dev', blackbox: 'Coffre Noir', netrunner: 'Suite Netrunner', memory: 'Banque Mémoire', media: 'Extracteur Multimédia', field: 'HUD de Terrain', blackout: 'Noyau Blackout', tradedeck: 'Pont de Trading',
    d_bridge: 'Matrice d’onglets, macros et contrôles système', d_ghostshell: 'Navigation multi-comptes en conteneurs et favoris', d_research: 'Extraction de pages, traitement par lots et synthèse IA', d_copilot: 'Tâches IA en parallèle, résumés, briefing et aide au code', d_leads: 'Extraction de contacts par IA, tableau modifiable, export CSV et Markdown', d_forge: 'Décodeur JWT, hachages, JSON, regex et chmod', d_blackbox: 'Identifiants, clés API, 2FA et notes chiffrés en AES-256', d_netrunner: 'Requêtes DNS, audit des en-têtes, carte LAN et CyberShell', d_memory: 'Presse-papiers de 20 clips avec effacement automatique en 60 s', d_media: 'Constructeur de pipelines yt-dlp et FFmpeg pour Linux et Termux', d_field: 'Télémétrie de l’appareil, spectre audio et scanner optique', d_blackout: 'Archive de référence hors ligne et sauvegardes .deck', d_tradedeck: 'Trading MT5 et simulé avec analyse technique revue par IA',
    search: 'Rechercher', commandPalette: 'Palette de commandes', clips: 'Clips', panicLock: 'Verrouillage d’urgence', burnerTab: 'Onglet éphémère', pauseAgents: 'Pause des agents', modules: 'Modules', loadingModule: 'Chargement du module…',
    browser: 'Navigateur', history: 'Historique', downloads: 'Téléchargements', extensions: 'Extensions', settings: 'Paramètres', profiles: 'Profils', bookmarks: 'Favoris', blocklist: 'Liste de blocage', split: 'Scinder', session: 'Session', vault: 'Coffre', aiPanel: 'Panneau IA',
    live: 'Direct', lite: 'Léger', direct: 'Brut', home: 'Accueil', reader: 'Lecture', links: 'Liens', social: 'Social', notes: 'Notes et JS', go: 'Aller', clone: 'Cloner', audit: 'Auditer', rip: 'Extraire', back: 'Retour', forward: 'Suivant', reload: 'Recharger',
    findInPage: 'Rechercher dans la page', print: 'Imprimer', devTools: 'Outils de dev', newTab: 'Nouvel onglet', newAccount: 'Nouveau compte', openExternal: 'Ouvrir à l’extérieur', translate: 'Traduire', summarize: 'Résumer', cancel: 'Annuler', copy: 'Copier', language: 'Langue',
  },
  de: {
    core: 'Kern', security: 'Sicherheit', utilities: 'Dienstprogramme', trading: 'Trading',
    bridge: 'Kommandobrücke', ghostshell: 'GhostShell', research: 'Forschungslabor', copilot: 'Neural-Co-Pilot', leads: 'Kontakte und Tabellen', forge: 'Dev-Schmiede', blackbox: 'Blackbox-Tresor', netrunner: 'Netrunner-Suite', memory: 'Speicherbank', media: 'Media-Ripper', field: 'Feld-HUD', blackout: 'Blackout-Kern', tradedeck: 'Trade-Deck',
    d_bridge: 'Tab-Matrix, Makros und Systemsteuerung', d_ghostshell: 'Multi-Konto-Container-Browsing und Lesezeichen', d_research: 'Seiten-Scraper, Stapel-Extraktion und KI-Synthese', d_copilot: 'Parallele KI-Lanes, Zusammenfassungen, Briefing und Code-Hilfe', d_leads: 'KI-Kontakt-Extraktion, bearbeitbare Tabelle, CSV- und Markdown-Export', d_forge: 'JWT-Decoder, Hashes, JSON, Regex und chmod', d_blackbox: 'AES-256-verschlüsselte Logins, API-Schlüssel, 2FA und Notizen', d_netrunner: 'DNS-Abfragen, Header-Audit, LAN-Karte und CyberShell', d_memory: 'Zwischenablage mit 20 Clips und Auto-Löschen nach 60 s', d_media: 'yt-dlp- und FFmpeg-Pipeline-Builder für Linux und Termux', d_field: 'Geräte-Telemetrie, Audiospektrum und Optik-Scanner', d_blackout: 'Offline-Referenzarchiv und .deck-Backups', d_tradedeck: 'MT5- und Papier-Trading mit KI-geprüfter technischer Analyse',
    search: 'Suche', commandPalette: 'Befehlspalette', clips: 'Clips', panicLock: 'Panik-Sperre', burnerTab: 'Wegwerf-Tab', pauseAgents: 'Agenten pausieren', modules: 'Module', loadingModule: 'Modul wird geladen…',
    browser: 'Browser', history: 'Verlauf', downloads: 'Downloads', extensions: 'Erweiterungen', settings: 'Einstellungen', profiles: 'Profile', bookmarks: 'Lesezeichen', blocklist: 'Sperrliste', split: 'Teilen', session: 'Sitzung', vault: 'Tresor', aiPanel: 'KI-Panel',
    live: 'Live', lite: 'Lite', direct: 'Direkt', home: 'Start', reader: 'Leser', links: 'Links', social: 'Social', notes: 'Notizen und JS', go: 'Los', clone: 'Klonen', audit: 'Prüfen', rip: 'Rippen', back: 'Zurück', forward: 'Vorwärts', reload: 'Neu laden',
    findInPage: 'Auf Seite suchen', print: 'Drucken', devTools: 'Entwicklertools', newTab: 'Neuer Tab', newAccount: 'Neues Konto', openExternal: 'Extern öffnen', translate: 'Übersetzen', summarize: 'Zusammenfassen', cancel: 'Abbrechen', copy: 'Kopieren', language: 'Sprache',
  },
  pt: {
    core: 'Principal', security: 'Segurança', utilities: 'Utilitários', trading: 'Trading',
    bridge: 'Ponte de Comando', ghostshell: 'GhostShell', research: 'Laboratório', copilot: 'Co-Piloto Neural', leads: 'Contatos e Planilhas', forge: 'Forja Dev', blackbox: 'Cofre Blackbox', netrunner: 'Suíte Netrunner', memory: 'Banco de Memória', media: 'Extrator de Mídia', field: 'HUD de Campo', blackout: 'Núcleo Blackout', tradedeck: 'Deck de Trading',
    d_bridge: 'Matriz de abas, macros e controles do sistema', d_ghostshell: 'Navegação com contêineres multi-conta e favoritos', d_research: 'Extrator de páginas, processamento em lote e síntese com IA', d_copilot: 'Faixas de IA em paralelo, resumos, briefing e ajuda de código', d_leads: 'Extração de contatos com IA, planilha editável, exportação CSV e Markdown', d_forge: 'Decodificador JWT, hashes, JSON, regex e chmod', d_blackbox: 'Logins, chaves de API, 2FA e notas criptografados com AES-256', d_netrunner: 'Consultas DNS, auditoria de cabeçalhos, mapa LAN e CyberShell', d_memory: 'Área de transferência com 20 clipes e apagamento automático em 60 s', d_media: 'Construtor de pipelines yt-dlp e FFmpeg para Linux e Termux', d_field: 'Telemetria do dispositivo, espectro de áudio e scanner óptico', d_blackout: 'Arquivo de referência offline e backups .deck', d_tradedeck: 'Trading MT5 e simulado com análise técnica revisada por IA',
    search: 'Buscar', commandPalette: 'Paleta de comandos', clips: 'Clipes', panicLock: 'Bloqueio de pânico', burnerTab: 'Aba descartável', pauseAgents: 'Pausar agentes', modules: 'Módulos', loadingModule: 'Carregando módulo…',
    browser: 'Navegador', history: 'Histórico', downloads: 'Downloads', extensions: 'Extensões', settings: 'Configurações', profiles: 'Perfis', bookmarks: 'Favoritos', blocklist: 'Lista de bloqueio', split: 'Dividir', session: 'Sessão', vault: 'Cofre', aiPanel: 'Painel de IA',
    live: 'Ao vivo', lite: 'Leve', direct: 'Direto', home: 'Início', reader: 'Leitor', links: 'Links', social: 'Social', notes: 'Notas e JS', go: 'Ir', clone: 'Clonar', audit: 'Auditar', rip: 'Extrair', back: 'Voltar', forward: 'Avançar', reload: 'Recarregar',
    findInPage: 'Buscar na página', print: 'Imprimir', devTools: 'Ferramentas', newTab: 'Nova aba', newAccount: 'Nova conta', openExternal: 'Abrir externamente', translate: 'Traduzir', summarize: 'Resumir', cancel: 'Cancelar', copy: 'Copiar', language: 'Idioma',
  },
  ru: {
    core: 'Основное', security: 'Безопасность', utilities: 'Утилиты', trading: 'Трейдинг',
    bridge: 'Мостик управления', ghostshell: 'GhostShell', research: 'Лаборатория', copilot: 'Нейро-копилот', leads: 'Контакты и таблицы', forge: 'Кузница Dev', blackbox: 'Сейф Blackbox', netrunner: 'Комплект Netrunner', memory: 'Банк памяти', media: 'Медиа-рипер', field: 'HUD поля', blackout: 'Ядро Blackout', tradedeck: 'Торговая палуба',
    d_bridge: 'Матрица вкладок, макросы и управление системой', d_ghostshell: 'Мультиаккаунтный браузинг в контейнерах и закладки', d_research: 'Сбор страниц, пакетная извлечение и синтез с ИИ', d_copilot: 'Параллельные ИИ-задачи, резюме, брифинг и помощь с кодом', d_leads: 'Извлечение контактов с ИИ, редактируемая таблица, экспорт CSV и Markdown', d_forge: 'Декодер JWT, хеши, JSON, regex и chmod', d_blackbox: 'Логины, API-ключи, 2FA и заметки в шифре AES-256', d_netrunner: 'DNS-запросы, аудит заголовков, карта LAN и CyberShell', d_memory: 'Буфер обмена на 20 клипов с автоочисткой за 60 с', d_media: 'Конструктор пайплайнов yt-dlp и FFmpeg для Linux и Termux', d_field: 'Телеметрия устройства, аудиоспектр и оптический сканер', d_blackout: 'Офлайн-архив справочников и бэкапы .deck', d_tradedeck: 'Торговля через MT5 и на демо-счёте с теханализом и проверкой ИИ',
    search: 'Поиск', commandPalette: 'Палитра команд', clips: 'Клипы', panicLock: 'Паническая блокировка', burnerTab: 'Одноразовая вкладка', pauseAgents: 'Пауза агентов', modules: 'Модули', loadingModule: 'Загрузка модуля…',
    browser: 'Браузер', history: 'История', downloads: 'Загрузки', extensions: 'Расширения', settings: 'Настройки', profiles: 'Профили', bookmarks: 'Закладки', blocklist: 'Чёрный список', split: 'Разделить', session: 'Сессия', vault: 'Сейф', aiPanel: 'Панель ИИ',
    live: 'Live', lite: 'Lite', direct: 'Напрямую', home: 'Главная', reader: 'Чтение', links: 'Ссылки', social: 'Соцсети', notes: 'Заметки и JS', go: 'Перейти', clone: 'Клонировать', audit: 'Аудит', rip: 'Скачать', back: 'Назад', forward: 'Вперёд', reload: 'Обновить',
    findInPage: 'Найти на странице', print: 'Печать', devTools: 'Инструменты', newTab: 'Новая вкладка', newAccount: 'Новый аккаунт', openExternal: 'Открыть снаружи', translate: 'Перевести', summarize: 'Резюмировать', cancel: 'Отмена', copy: 'Копировать', language: 'Язык',
  },
  ar: {
    core: 'الأساسيات', security: 'الأمان', utilities: 'الأدوات', trading: 'التداول',
    bridge: 'جسر القيادة', ghostshell: 'GhostShell', research: 'مختبر البحث', copilot: 'المساعد العصبي', leads: 'العملاء والجداول', forge: 'مِحراك المطورين', blackbox: 'خزنة Blackbox', netrunner: 'حزمة Netrunner', memory: 'بنك الذاكرة', media: 'مستخرج الوسائط', field: 'شاشة الميدان', blackout: 'نواة Blackout', tradedeck: 'سطح التداول',
    d_bridge: 'مصفوفة التبويبات والوحدات والتحكم بالنظام', d_ghostshell: 'تصفح متعدد الحسابات في حاويات مع الإشارات المرجعية', d_research: 'استخراج الصفحات والمعالجة الدفعية والتوليف بالذكاء الاصطناعي', d_copilot: 'مسارات ذكاء اصطناعي متوازية والتلخيص والإيجاز ومساعدة البرمجة', d_leads: 'استخراج جهات الاتصال بالذكاء الاصطناعي وجدول قابل للتعديل وتصدير CSV وMarkdown', d_forge: 'فكّ JWT والتجزئات وJSON والتعبيرات النمطية وchmod', d_blackbox: 'تسجيلات الدخول ومفاتيح API والتحقق الثنائي والملاحظات مشفّرة AES-256', d_netrunner: 'استعلامات DNS وتدقيق الترويسات وخريطة الشبكة وCyberShell', d_memory: 'حافظة بقصاصات عشرين مع مسح تلقائي خلال ٦٠ ثانية', d_media: 'منشئ خطوط yt-dlp وFFmpeg لنظامي Linux وTermux', d_field: 'قياسات الجهاز وطيف الصوت والماسح الضوئي', d_blackout: 'أرشيف مرجعي دون اتصال ونُسخ .deck', d_tradedeck: 'التداول عبر MT5 والورقي مع تحليل فني راجعته الذكاء الاصطناعي',
    search: 'بحث', commandPalette: 'لوحة الأوامر', clips: 'القصاصات', panicLock: 'قفل الطوارئ', burnerTab: 'تبويب مؤقت', pauseAgents: 'إيقاف الوكلاء', modules: 'الوحدات', loadingModule: 'جارٍ تحميل الوحدة…',
    browser: 'المتصفح', history: 'السجل', downloads: 'التنزيلات', extensions: 'الإضافات', settings: 'الإعدادات', profiles: 'الملفات الشخصية', bookmarks: 'الإشارات المرجعية', blocklist: 'قائمة الحظر', split: 'تقسيم', session: 'الجلسة', vault: 'الخزنة', aiPanel: 'لوحة الذكاء',
    live: 'مباشر', lite: 'خفيف', direct: 'مباشر بلا وسيط', home: 'الرئيسية', reader: 'القارئ', links: 'الروابط', social: 'التواصل', notes: 'الملاحظات وJS', go: 'اذهب', clone: 'نسخ', audit: 'تدقيق', rip: 'تنزيل', back: 'رجوع', forward: 'تقدّم', reload: 'إعادة تحميل',
    findInPage: 'بحث في الصفحة', print: 'طباعة', devTools: 'أدوات المطوّر', newTab: 'تبويب جديد', newAccount: 'حساب جديد', openExternal: 'فتح خارجيًا', translate: 'ترجمة', summarize: 'تلخيص', cancel: 'إلغاء', copy: 'نسخ', language: 'اللغة',
  },
  hi: {
    core: 'मुख्य', security: 'सुरक्षा', utilities: 'उपयोगिताएँ', trading: 'ट्रेडिंग',
    bridge: 'कमांड ब्रिज', ghostshell: 'GhostShell', research: 'रिसर्च लैब', copilot: 'न्यूरल को-पायलट', leads: 'लीड्स और शीट्स', forge: 'डेव फोर्ज', blackbox: 'ब्लैकबॉक्स वॉल्ट', netrunner: 'नेटरनर सुइट', memory: 'मेमोरी बैंक', media: 'मीडिया रिपर', field: 'फील्ड HUD', blackout: 'ब्लैकआउट कोर', tradedeck: 'ट्रेड डेक',
    d_bridge: 'टैब मैट्रिक्स, मैक्रोज़ और सिस्टम नियंत्रण', d_ghostshell: 'मल्टी-अकाउंट कंटेनर ब्राउज़िंग और बुकमार्क्स', d_research: 'पेज स्क्रैपर, बैच एक्सट्रैक्टर और AI संश्लेषण', d_copilot: 'समानांतर AI लेन, सारांश, ब्रीफिंग और कोड सहायक', d_leads: 'AI संपर्क एक्सट्रैक्टर, संपादन योग्य शीट, CSV और Markdown निर्यात', d_forge: 'JWT डिकोडर, हैश, JSON, regex और chmod उपकरण', d_blackbox: 'AES-256 एन्क्रिप्टेड लॉगिन, API कुंजी, 2FA और नोट्स', d_netrunner: 'DNS लुकअप, हेडर ऑडिट, LAN मानचित्र और CyberShell', d_memory: '20 क्लिप का क्लिपबोर्ड, 60 सेकंड में ऑटो-वाइप', d_media: 'Linux और Termux के लिए yt-dlp और FFmpeg पाइपलाइन निर्माता', d_field: 'डिवाइस टेलीमेट्री, ऑडियो स्पेक्ट्रम और ऑप्टिक स्कैनर', d_blackout: 'ऑफ़लाइन संदर्भ संग्रह और .deck बैकअप', d_tradedeck: 'MT5 और पेपर ट्रेडिंग, AI-समीक्षित तकनीकी विश्लेषण के साथ',
    search: 'खोजें', commandPalette: 'कमांड पैलेट', clips: 'क्लिप्स', panicLock: 'पैनिक लॉक', burnerTab: 'बर्नर टैब', pauseAgents: 'एजेंट रोकें', modules: 'मॉड्यूल', loadingModule: 'मॉड्यूल लोड हो रहा है…',
    browser: 'ब्राउज़र', history: 'इतिहास', downloads: 'डाउनलोड', extensions: 'एक्सटेंशन', settings: 'सेटिंग्स', profiles: 'प्रोफ़ाइल', bookmarks: 'बुकमार्क्स', blocklist: 'ब्लॉकलिस्ट', split: 'स्प्लिट', session: 'सेशन', vault: 'वॉल्ट', aiPanel: 'AI पैनल',
    live: 'लाइव', lite: 'लाइट', direct: 'डायरेक्ट', home: 'होम', reader: 'रीडर', links: 'लिंक', social: 'सोशल', notes: 'नोट्स और JS', go: 'जाएँ', clone: 'क्लोन', audit: 'ऑडिट', rip: 'रिप', back: 'पीछे', forward: 'आगे', reload: 'रीलोड',
    findInPage: 'पेज में खोजें', print: 'प्रिंट', devTools: 'डेवटूल्स', newTab: 'नया टैब', newAccount: 'नया खाता', openExternal: 'बाहर खोलें', translate: 'अनुवाद', summarize: 'सारांश', cancel: 'रद्द करें', copy: 'कॉपी', language: 'भाषा',
  },
  bn: {
    core: 'মূল', security: 'নিরাপত্তা', utilities: 'সুবিধা', trading: 'ট্রেডিং',
    bridge: 'কমান্ড ব্রিজ', ghostshell: 'GhostShell', research: 'রিসার্চ ল্যাব', copilot: 'নিউরাল কো-পাইলট', leads: 'লিডস ও শিট', forge: 'ডেভ ফোর্জ', blackbox: 'ব্ল্যাকবক্স ভল্ট', netrunner: 'নেটরানার স্যুট', memory: 'মেমোরি ব্যাংক', media: 'মিডিয়া রিপার', field: 'ফিল্ড HUD', blackout: 'ব্ল্যাকআউট কোর', tradedeck: 'ট্রেড ডেক',
    d_bridge: 'ট্যাব ম্যাট্রিক্স, ম্যাক্রো এবং সিস্টেম নিয়ন্ত্রণ', d_ghostshell: 'মাল্টি-অ্যাকাউন্ট কন্টেইনার ব্রাউজিং ও বুকমার্ক', d_research: 'পেজ স্ক্র্যাপার, ব্যাচ এক্সট্র্যাক্টর এবং AI সংশ্লেষণ', d_copilot: 'সমান্তরাল AI লেন, সারসংক্ষেপ, ব্রিফিং ও কোড সহায়ক', d_leads: 'AI পরিচিতি এক্সট্র্যাক্টর, সম্পাদনাযোগ্য শিট, CSV ও Markdown রপ্তানি', d_forge: 'JWT ডিকোডার, হ্যাশ, JSON, regex এবং chmod টুল', d_blackbox: 'AES-256 এনক্রিপ্টেড লগইন, API কী, 2FA ও নোট', d_netrunner: 'DNS লুকআপ, হেডার অডিট, LAN মানচিত্র ও CyberShell', d_memory: '২০ ক্লিপের ক্লিপবোর্ড, ৬০ সেকেন্ডে স্বয়ংক্রিয় মুছে যায়', d_media: 'Linux ও Termux-এর জন্য yt-dlp এবং FFmpeg পাইপলাইন নির্মাতা', d_field: 'ডিভাইস টেলিমেট্রি, অডিও স্পেকট্রাম ও অপটিক স্ক্যানার', d_blackout: 'অফলাইন রেফারেন্স সংরক্ষণাগার ও .deck ব্যাকআপ', d_tradedeck: 'MT5 ও পেপার ট্রেডিং, AI-পর্যালোচিত প্রযুক্তিগত বিশ্লেষণসহ',
    search: 'খুঁজুন', commandPalette: 'কমান্ড প্যালেট', clips: 'ক্লিপ', panicLock: 'প্যানিক লক', burnerTab: 'বার্নার ট্যাব', pauseAgents: 'এজেন্ট বিরতি', modules: 'মডিউল', loadingModule: 'মডিউল লোড হচ্ছে…',
    browser: 'ব্রাউজার', history: 'ইতিহাস', downloads: 'ডাউনলোড', extensions: 'এক্সটেনশন', settings: 'সেটিংস', profiles: 'প্রোফাইল', bookmarks: 'বুকমার্ক', blocklist: 'ব্লকলিস্ট', split: 'স্প্লিট', session: 'সেশন', vault: 'ভল্ট', aiPanel: 'AI প্যানেল',
    live: 'লাইভ', lite: 'লাইট', direct: 'সরাসরি', home: 'হোম', reader: 'রিডার', links: 'লিংক', social: 'সোশ্যাল', notes: 'নোট ও JS', go: 'যান', clone: 'ক্লোন', audit: 'অডিট', rip: 'রিপ', back: 'পিছনে', forward: 'সামনে', reload: 'রিলোড',
    findInPage: 'পৃষ্ঠায় খুঁজুন', print: 'প্রিন্ট', devTools: 'ডেভটুলস', newTab: 'নতুন ট্যাব', newAccount: 'নতুন অ্যাকাউন্ট', openExternal: 'বাইরে খুলুন', translate: 'অনুবাদ', summarize: 'সারসংক্ষেপ', cancel: 'বাতিল', copy: 'কপি', language: 'ভাষা',
  },
  zh: {
    core: '核心', security: '安全', utilities: '工具', trading: '交易',
    bridge: '指挥桥', ghostshell: 'GhostShell 浏览器', research: '研究实验室', copilot: '神经副驾驶', leads: '线索与表格', forge: '开发者熔炉', blackbox: '黑匣子保险库', netrunner: '网络行者套件', memory: '记忆库', media: '媒体抓取', field: '现场仪表', blackout: '离线核心', tradedeck: '交易甲板',
    d_bridge: '标签矩阵、宏和系统控制', d_ghostshell: '多账户容器浏览与书签', d_research: '网页抓取、批量提取和 AI 综合', d_copilot: '并行 AI 通道、摘要、简报和代码助手', d_leads: 'AI 联系人提取、可编辑表格、CSV 与 Markdown 导出', d_forge: 'JWT 解码、哈希、JSON、正则和 chmod 工具', d_blackbox: 'AES-256 加密的登录、API 密钥、双因素验证和笔记', d_netrunner: 'DNS 查询、头部审计、局域网地图和 CyberShell', d_memory: '20 条剪贴记录，60 秒自动清除', d_media: '适用于 Linux 和 Termux 的 yt-dlp 与 FFmpeg 管道构建器', d_field: '设备遥测、音频频谱和光学扫描', d_blackout: '离线参考档案和 .deck 备份', d_tradedeck: 'MT5 与模拟交易，附 AI 复核的技术分析',
    search: '搜索', commandPalette: '命令面板', clips: '剪贴', panicLock: '紧急锁定', burnerTab: '临时标签页', pauseAgents: '暂停代理', modules: '模块', loadingModule: '正在加载模块…',
    browser: '浏览器', history: '历史', downloads: '下载', extensions: '扩展', settings: '设置', profiles: '配置文件', bookmarks: '书签', blocklist: '屏蔽列表', split: '分屏', session: '会话', vault: '保险库', aiPanel: 'AI 面板',
    live: '实时', lite: '精简', direct: '直接', home: '主页', reader: '阅读', links: '链接', social: '社交', notes: '笔记与 JS', go: '前往', clone: '克隆', audit: '审计', rip: '抓取', back: '后退', forward: '前进', reload: '重新加载',
    findInPage: '页内查找', print: '打印', devTools: '开发者工具', newTab: '新标签页', newAccount: '新建账户', openExternal: '在外部打开', translate: '翻译', summarize: '总结', cancel: '取消', copy: '复制', language: '语言',
  },
  ja: {
    core: 'コア', security: 'セキュリティ', utilities: 'ユーティリティ', trading: 'トレード',
    bridge: 'ブリッジデッキ', ghostshell: 'GhostShell', research: 'リサーチラボ', copilot: 'ニューラル・コパイロット', leads: 'リードとシート', forge: 'デヴ・フォージ', blackbox: 'ブラックボックス保管庫', netrunner: 'ネットランナー・スイート', memory: 'メモリバンク', media: 'メディアリッパー', field: 'フィールドHUD', blackout: 'ブラックアウト・コア', tradedeck: 'トレードデッキ',
    d_bridge: 'タブマトリクス、マクロ、システム制御', d_ghostshell: 'マルチアカウントのコンテナブラウジングとブックマーク', d_research: 'ページ取得、一括抽出、AI 要約', d_copilot: '並列 AI レーン、要約、ブリーフィング、コード支援', d_leads: 'AI による連絡先抽出、編集可能なシート、CSV・Markdown 出力', d_forge: 'JWT デコーダー、ハッシュ、JSON、正規表現、chmod', d_blackbox: 'AES-256 で暗号化されたログイン、API キー、2FA、メモ', d_netrunner: 'DNS ルックアップ、ヘッダー監査、LAN マップ、CyberShell', d_memory: '20 件のクリップボード履歴、60 秒で自動消去', d_media: 'Linux と Termux 向け yt-dlp・FFmpeg パイプライン構築', d_field: 'デバイスのテレメトリ、音声スペクトラム、光学スキャナー', d_blackout: 'オフラインのリファレンスアーカイブと .deck バックアップ', d_tradedeck: 'MT5 とペーパートレード、AI レビュー付きテクニカル分析',
    search: '検索', commandPalette: 'コマンドパレット', clips: 'クリップ', panicLock: 'パニックロック', burnerTab: '使い捨てタブ', pauseAgents: 'エージェントを一時停止', modules: 'モジュール', loadingModule: 'モジュールを読み込み中…',
    browser: 'ブラウザ', history: '履歴', downloads: 'ダウンロード', extensions: '拡張機能', settings: '設定', profiles: 'プロファイル', bookmarks: 'ブックマーク', blocklist: 'ブロックリスト', split: '分割', session: 'セッション', vault: '保管庫', aiPanel: 'AI パネル',
    live: 'ライブ', lite: 'ライト', direct: 'ダイレクト', home: 'ホーム', reader: 'リーダー', links: 'リンク', social: 'ソーシャル', notes: 'メモと JS', go: '移動', clone: '複製', audit: '監査', rip: '取得', back: '戻る', forward: '進む', reload: '再読み込み',
    findInPage: 'ページ内検索', print: '印刷', devTools: '開発者ツール', newTab: '新しいタブ', newAccount: '新しいアカウント', openExternal: '外部で開く', translate: '翻訳', summarize: '要約', cancel: 'キャンセル', copy: 'コピー', language: '言語',
  },
  ko: {
    core: '핵심', security: '보안', utilities: '유틸리티', trading: '트레이딩',
    bridge: '브리지 덱', ghostshell: 'GhostShell', research: '리서치 랩', copilot: '뉴럴 코파일럿', leads: '리드 & 시트', forge: '개발 포지', blackbox: '블랙박스 볼트', netrunner: '넷러너 스위트', memory: '메모리 뱅크', media: '미디어 리퍼', field: '필드 HUD', blackout: '블랙아웃 코어', tradedeck: '트레이드 덱',
    d_bridge: '탭 매트릭스, 매크로, 시스템 제어', d_ghostshell: '다중 계정 컨테이너 브라우징과 북마크', d_research: '페이지 스크래퍼, 일괄 추출, AI 종합', d_copilot: '병렬 AI 레인, 요약, 브리핑, 코드 도우미', d_leads: 'AI 연락처 추출, 편집 가능한 시트, CSV·Markdown 내보내기', d_forge: 'JWT 디코더, 해시, JSON, 정규식, chmod 도구', d_blackbox: 'AES-256 암호화 로그인, API 키, 2FA, 메모', d_netrunner: 'DNS 조회, 헤더 감사, LAN 지도, CyberShell', d_memory: '20개 클립 클립보드, 60초 자동 삭제', d_media: 'Linux와 Termux용 yt-dlp·FFmpeg 파이프라인 빌더', d_field: '기기 원격 측정, 오디오 스펙트럼, 광학 스캐너', d_blackout: '오프라인 참고 자료 보관소와 .deck 백업', d_tradedeck: 'MT5 및 페이퍼 트레이딩, AI 검토 기술 분석',
    search: '검색', commandPalette: '명령 팔레트', clips: '클립', panicLock: '패닉 잠금', burnerTab: '임시 탭', pauseAgents: '에이전트 일시정지', modules: '모듈', loadingModule: '모듈 불러오는 중…',
    browser: '브라우저', history: '기록', downloads: '다운로드', extensions: '확장', settings: '설정', profiles: '프로필', bookmarks: '북마크', blocklist: '차단 목록', split: '분할', session: '세션', vault: '볼트', aiPanel: 'AI 패널',
    live: '라이브', lite: '라이트', direct: '다이렉트', home: '홈', reader: '리더', links: '링크', social: '소셜', notes: '메모 & JS', go: '이동', clone: '복제', audit: '감사', rip: '추출', back: '뒤로', forward: '앞으로', reload: '새로고침',
    findInPage: '페이지에서 찾기', print: '인쇄', devTools: '개발자 도구', newTab: '새 탭', newAccount: '새 계정', openExternal: '외부에서 열기', translate: '번역', summarize: '요약', cancel: '취소', copy: '복사', language: '언어',
  },
  id: {
    core: 'Inti', security: 'Keamanan', utilities: 'Utilitas', trading: 'Perdagangan',
    bridge: 'Jembatan Komando', ghostshell: 'GhostShell', research: 'Lab Riset', copilot: 'Co-Pilot Neural', leads: 'Prospek & Lembar', forge: 'Tempa Dev', blackbox: 'Brankas Blackbox', netrunner: 'Paket Netrunner', memory: 'Bank Memori', media: 'Perambah Media', field: 'HUD Lapangan', blackout: 'Inti Blackout', tradedeck: 'Dek Perdagangan',
    d_bridge: 'Matriks tab, makro, dan kontrol sistem', d_ghostshell: 'Penjelajahan multi-akun dalam kontainer dan markah', d_research: 'Pengambil halaman, ekstraksi massal, dan sintesis AI', d_copilot: 'Jalur AI paralel, ringkasan, briefing, dan bantuan kode', d_leads: 'Ekstraktor kontak AI, lembar yang dapat diedit, ekspor CSV dan Markdown', d_forge: 'Dekoder JWT, hash, JSON, regex, dan chmod', d_blackbox: 'Login, kunci API, 2FA, dan catatan terenkripsi AES-256', d_netrunner: 'Pencarian DNS, audit header, peta LAN, dan CyberShell', d_memory: 'Papan klip 20 potongan dengan hapus otomatis 60 detik', d_media: 'Pembangun pipeline yt-dlp dan FFmpeg untuk Linux dan Termux', d_field: 'Telemetri perangkat, spektrum audio, dan pemindai optik', d_blackout: 'Arsip referensi luring dan cadangan .deck', d_tradedeck: 'Perdagangan MT5 dan kertas dengan analisis teknis yang ditinjau AI',
    search: 'Cari', commandPalette: 'Palet perintah', clips: 'Klip', panicLock: 'Kunci Darurat', burnerTab: 'Tab Sekali Pakai', pauseAgents: 'Jeda Agen', modules: 'Modul', loadingModule: 'Memuat modul…',
    browser: 'Browser', history: 'Riwayat', downloads: 'Unduhan', extensions: 'Ekstensi', settings: 'Pengaturan', profiles: 'Profil', bookmarks: 'Markah', blocklist: 'Daftar blokir', split: 'Bagi', session: 'Sesi', vault: 'Brankas', aiPanel: 'Panel AI',
    live: 'Langsung', lite: 'Ringan', direct: 'Direct', home: 'Beranda', reader: 'Pembaca', links: 'Tautan', social: 'Sosial', notes: 'Catatan & JS', go: 'Buka', clone: 'Gandakan', audit: 'Audit', rip: 'Ambil', back: 'Kembali', forward: 'Maju', reload: 'Muat ulang',
    findInPage: 'Cari di halaman', print: 'Cetak', devTools: 'Alat Pengembang', newTab: 'Tab Baru', newAccount: 'Akun Baru', openExternal: 'Buka di luar', translate: 'Terjemahkan', summarize: 'Ringkas', cancel: 'Batal', copy: 'Salin', language: 'Bahasa',
  },
};

export { DICTIONARIES };

const STORAGE_KEY = 'cyberdeck.lang';
const listeners = new Set<() => void>();
let current: string = (() => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && DICTIONARIES[saved]) return saved;
  } catch {
    /* ignore */
  }
  const nav = typeof navigator !== 'undefined' ? (navigator.language || 'en').split('-')[0] : 'en';
  return DICTIONARIES[nav] ? nav : 'en';
})();

export function getLanguageCode(): string {
  return current;
}
export function getLanguage(): Language {
  return LANGUAGES.find((l) => l.code === current) ?? LANGUAGES[0];
}
export function setLanguage(code: string): void {
  if (!DICTIONARIES[code] || code === current) return;
  current = code;
  try {
    localStorage.setItem(STORAGE_KEY, code);
  } catch {
    /* ignore */
  }
  applyDocumentAttributes();
  listeners.forEach((fn) => fn());
}
export function applyDocumentAttributes(): void {
  if (typeof document === 'undefined') return;
  const lang = getLanguage();
  document.documentElement.lang = lang.code;
  document.documentElement.dir = lang.dir;
}

function translate(key: I18nKey): string {
  const dict = DICTIONARIES[current] ?? DICTIONARIES.en;
  return dict[key] ?? DICTIONARIES.en[key] ?? key;
}

/** Reactive translation hook: `const t = useT(); t('search')`. */
export function useT(): (key: I18nKey) => string {
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
    () => 'en'
  );
  return translate;
}

export function t(key: I18nKey): string {
  return translate(key);
}
