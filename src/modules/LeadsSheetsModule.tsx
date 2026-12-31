import { useEffect, useMemo, useState } from 'react';
import { Download, FileText, Loader2, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import { useDeck } from '../context/DeckContext';
import type { LeadRecord } from '../types/cyberdeck';

// Neutralize CSV formula injection (Excel / Google Sheets safety)
function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function LeadsSheetsModule() {
  const { leads, addLeads, updateLead, removeLead, clearLeads, intent, clearIntent, notify } = useDeck();

  const [rawText, setRawText] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  // Manual row form
  const [name, setName] = useState('');
  const [company, setCompany] = useState('');
  const [role, setRole] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [website, setWebsite] = useState('');

  useEffect(() => {
    if (intent.extractLeadsText) {
      setRawText(intent.extractLeadsText);
      clearIntent();
    }
  }, [clearIntent, intent.extractLeadsText]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return leads;
    return leads.filter((l) =>
      [l.name, l.company, l.role, l.email, l.phone, l.tag, l.notes].some((v) => v.toLowerCase().includes(q))
    );
  }, [leads, search]);

  const handleExtract = async () => {
    if (!rawText.trim() || extracting) return;
    setExtracting(true);
    setError('');
    try {
      const resp = await fetch('/api/ai/extract-leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: rawText.trim() }),
      });
      const data = (await resp.json()) as {
        leads?: Array<Omit<LeadRecord, 'id' | 'createdAt'>>;
        error?: string;
      };
      if (!resp.ok || !Array.isArray(data.leads)) {
        setError(data.error ?? 'Could not extract leads.');
      } else if (data.leads.length === 0) {
        setError('No contact records found in that text.');
      } else {
        addLeads(data.leads);
        setRawText('');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setExtracting(false);
    }
  };

  const handleAddManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() && !company.trim() && !email.trim()) return;
    addLeads([
      {
        name: name.trim(),
        company: company.trim(),
        role: role.trim(),
        email: email.trim(),
        phone: phone.trim(),
        website: website.trim(),
        tag: 'Manual',
        notes: '',
      },
    ]);
    setName('');
    setCompany('');
    setRole('');
    setEmail('');
    setPhone('');
    setWebsite('');
  };

  const downloadFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(href);
    notify(`Exported ${filename}`, 'success');
  };

  const exportCsv = () => {
    const header = ['Name', 'Company', 'Role', 'Email', 'Phone', 'Website', 'Tag', 'Notes'].map(csvCell).join(',');
    const rows = leads.map((l) =>
      [l.name, l.company, l.role, l.email, l.phone, l.website, l.tag, l.notes].map(csvCell).join(',')
    );
    downloadFile([header, ...rows].join('\n'), `cyberdeck-leads-${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv;charset=utf-8');
  };

  const exportMarkdown = () => {
    const lines = [
      `# Cyberdeck Leads Report`,
      `Exported: ${new Date().toISOString()}`,
      `Total records: ${leads.length}`,
      '',
      '| Name | Company | Role | Email | Phone | Website | Notes |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      ...leads.map((l) =>
        `| ${[l.name, l.company, l.role, l.email, l.phone, l.website, l.notes].map((c) => c.replace(/\|/g, '\\|').replace(/\n/g, ' ')).join(' | ')} |`
      ),
    ].join('\n');
    downloadFile(lines, `cyberdeck-leads-${new Date().toISOString().slice(0, 10)}.md`, 'text/markdown;charset=utf-8');
  };

  const exportJson = () => {
    downloadFile(JSON.stringify(leads, null, 2), `cyberdeck-leads-${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
  };

  const dedupeAndCleanSheet = () => {
    if (leads.length === 0) return;
    const seen = new Set<string>();
    let removed = 0;
    let normalizedCount = 0;

    for (const row of leads) {
      const cleanName = row.name.trim();
      const cleanCompany = row.company.trim();
      const cleanRole = row.role.trim();
      const cleanEmail = row.email.trim().toLowerCase();
      const cleanPhone = row.phone.trim();
      const cleanWebsite = row.website.trim();

      const dedupeKey = cleanEmail
        ? `email:${cleanEmail}`
        : `identity:${cleanName.toLowerCase()}::${cleanCompany.toLowerCase()}::${cleanPhone}`;

      if (seen.has(dedupeKey)) {
        removeLead(row.id);
        removed += 1;
        continue;
      }
      seen.add(dedupeKey);

      if (
        cleanName !== row.name ||
        cleanCompany !== row.company ||
        cleanRole !== row.role ||
        cleanEmail !== row.email ||
        cleanPhone !== row.phone ||
        cleanWebsite !== row.website
      ) {
        updateLead(row.id, {
          name: cleanName,
          company: cleanCompany,
          role: cleanRole,
          email: cleanEmail,
          phone: cleanPhone,
          website: cleanWebsite,
        });
        normalizedCount += 1;
      }
    }

    if (removed === 0 && normalizedCount === 0) {
      notify('Sheet is already clean and deduplicated.', 'info');
    } else {
      notify(`Removed ${removed} duplicate${removed === 1 ? '' : 's'} · normalized ${normalizedCount} row${normalizedCount === 1 ? '' : 's'}.`, 'success');
    }
  };

  return (
    <div className="space-y-5">
      {/* AI Lead Extractor Box */}
      <div className="deck-surface rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">AI Lead Collector</h2>
            <p className="text-xs text-[#8B9BB0]">
              Paste emails, business cards, directory lists, or research notes to structure them into a clean exportable sheet.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={leads.length === 0}
              onClick={exportCsv}
              className="h-8 px-2.5 inline-flex items-center gap-1 text-xs text-[#22D3EE] bg-[#132230] border border-[#22D3EE]/30 rounded-lg disabled:opacity-40 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" /> CSV Sheet
            </button>
            <button
              type="button"
              disabled={leads.length === 0}
              onClick={exportMarkdown}
              className="h-8 px-2.5 inline-flex items-center gap-1 text-xs text-[#E6EDF3] bg-[#131922] border border-[#1E2736] rounded-lg disabled:opacity-40 whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" /> Docs (.md)
            </button>
            <button
              type="button"
              disabled={leads.length === 0}
              onClick={exportJson}
              className="h-8 px-2.5 text-xs text-[#C9D4E0] bg-[#131922] border border-[#1E2736] rounded-lg disabled:opacity-40 whitespace-nowrap"
            >
              JSON
            </button>
          </div>
        </div>

        <textarea
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder="Example: Maya Rahman, CTO at Northstar Labs, maya@northstar.example, +8801700000000, https://northstar.example..."
          rows={4}
          className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-3 text-xs text-white placeholder:text-[#5C6B80] outline-none focus:border-[#22D3EE]"
        />
        {error && <p className="text-xs text-[#FCA5A5]">{error}</p>}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-[#5C6B80]">Extracts only facts present in your text</span>
          <button
            type="button"
            disabled={extracting || !rawText.trim()}
            onClick={handleExtract}
            className="h-9 px-4 inline-flex items-center gap-1.5 text-xs font-medium bg-[#22D3EE] hover:bg-[#38BDF8] disabled:opacity-50 text-[#06080B] rounded-lg"
          >
            {extracting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            Extract to Sheet
          </button>
        </div>
      </div>

      {/* Quick Manual Row Entry */}
      <form onSubmit={handleAddManual} className="deck-surface rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-2 text-xs text-white outline-none" />
        <input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Company" className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-2 text-xs text-white outline-none" />
        <input value={role} onChange={(e) => setRole(e.target.value)} placeholder="Role" className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-2 text-xs text-white outline-none" />
        <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-2 text-xs font-mono text-white outline-none" />
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone" className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-2 text-xs font-mono text-white outline-none" />
        <input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="Website" className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-2 text-xs font-mono text-white outline-none" />
        <button type="submit" className="bg-[#132230] border border-[#22D3EE]/30 hover:border-[#22D3EE] text-[#22D3EE] text-xs font-medium rounded-lg px-3 py-2 inline-flex items-center justify-center gap-1">
          <Plus className="w-3.5 h-3.5" /> Add Row
        </button>
      </form>

      {/* Editable Spreadsheet Table */}
      <div className="deck-surface rounded-xl overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[#1E2736] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-[#5C6B80]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${leads.length} lead rows...`}
              className="flex-1 bg-transparent text-xs text-white outline-none"
            />
          </div>
          {leads.length > 0 && (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={dedupeAndCleanSheet}
                className="text-xs text-[#22D3EE] hover:underline whitespace-nowrap"
              >
                Dedupe &amp; Clean
              </button>
              <button type="button" onClick={clearLeads} className="text-xs text-[#8B9BB0] hover:text-[#EF4444] whitespace-nowrap">
                Clear sheet
              </button>
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#5C6B80]">
              No leads yet. Paste raw contact text above or add a row manually.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E2736] text-[#5C6B80]">
                  <th className="py-2.5 px-3 font-medium">Name</th>
                  <th className="py-2.5 px-3 font-medium">Company</th>
                  <th className="py-2.5 px-3 font-medium">Role</th>
                  <th className="py-2.5 px-3 font-medium">Email</th>
                  <th className="py-2.5 px-3 font-medium">Phone</th>
                  <th className="py-2.5 px-3 font-medium">Tag</th>
                  <th className="py-2.5 px-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2736]">
                {filtered.map((l) => (
                  <tr key={l.id} className="hover:bg-[#11161F]">
                    <td className="py-2 px-3">
                      <input
                        value={l.name}
                        onChange={(e) => updateLead(l.id, { name: e.target.value })}
                        className="bg-transparent text-white outline-none w-32"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        value={l.company}
                        onChange={(e) => updateLead(l.id, { company: e.target.value })}
                        className="bg-transparent text-[#C9D4E0] outline-none w-32"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        value={l.role}
                        onChange={(e) => updateLead(l.id, { role: e.target.value })}
                        className="bg-transparent text-[#8B9BB0] outline-none w-28"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        value={l.email}
                        onChange={(e) => updateLead(l.id, { email: e.target.value })}
                        className="bg-transparent font-mono text-[#22D3EE] outline-none w-44"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        value={l.phone}
                        onChange={(e) => updateLead(l.id, { phone: e.target.value })}
                        className="bg-transparent font-mono text-[#C9D4E0] outline-none w-32"
                      />
                    </td>
                    <td className="py-2 px-3 font-mono text-[#8B9BB0]">{l.tag || 'Lead'}</td>
                    <td className="py-2 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => removeLead(l.id)}
                        className="p-1 text-[#5C6B80] hover:text-[#EF4444]"
                        title="Delete row"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
