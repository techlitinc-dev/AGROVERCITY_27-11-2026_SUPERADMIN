import { useCallback, useEffect, useState, type FormEvent } from 'react';
import DataTable, { type Column } from './DataTable';
import KpiStat from './KpiStat';
import Modal from './Modal';
import { ApiClientError, chatApi, type ChatMessage, type ChatParty, type ChatRoom, type ChatRoomsResponse } from '../lib/api';
import { fmtNum } from '../lib/exporters';

const fmtDateTime = (v?: string | null) => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' });
};

const isMuted = (p?: ChatParty) => Boolean(p?.chatMutedUntil && new Date(p.chatMutedUntil).getTime() > Date.now());

type PendingAction =
  | { type: 'seal'; room: ChatRoom; sealed: boolean }
  | { type: 'mute'; party: ChatParty; mute: boolean }
  | { type: 'export'; room: ChatRoom };

function ActionReasonModal({
  action,
  onClose,
  onDone,
}: {
  action: PendingAction;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [reason, setReason] = useState('');
  const [hours, setHours] = useState('24');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const title =
    action.type === 'seal'
      ? action.sealed ? 'Seal conversation (read-only)' : 'Unseal conversation'
      : action.type === 'mute'
        ? action.mute ? `Mute chat — ${action.party.name || action.party.id}` : `Unmute chat — ${action.party.name || action.party.id}`
        : `Export chat — ${action.room.id}`;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 3) {
      setError('Please enter a reason (at least 3 characters).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (action.type === 'seal') {
        await chatApi.seal(action.room.id, { sealed: action.sealed, reason: reason.trim() });
        onDone(action.sealed ? 'Conversation sealed (read-only).' : 'Conversation unsealed.');
      } else if (action.type === 'mute') {
        if (action.mute) {
          await chatApi.mute(action.party.id, { hours: Math.max(1, Number(hours) || 24), reason: reason.trim() });
          onDone(`Chat muted for ${action.party.name || action.party.id}.`);
        } else {
          await chatApi.unmute(action.party.id, { reason: reason.trim() });
          onDone(`Chat unmuted for ${action.party.name || action.party.id}.`);
        }
      } else {
        const res = await chatApi.messages(action.room.id, { page: 1, pageSize: 500, order: 'asc', export: true, reason: reason.trim() });
        const transcript = [
          `Agrovercity Superadmin — Chat Transcript`,
          `Room: ${res.room.id} (${res.room.kindLabel ?? res.room.kind})`,
          `Farmer: ${res.room.farmerParty.name} (${res.room.farmerParty.phone || 'no phone'})`,
          `Other party: ${res.room.otherParty.name} (${res.room.otherParty.personaLabel ?? res.room.otherParty.persona}, ${res.room.otherParty.phone || 'no phone'})`,
          `Exported: ${new Date().toLocaleString('en-IN')}`,
          `Reason: ${reason.trim()}`,
          '',
          ...res.data.map((m) => `[${fmtDateTime(m.createdAt)}] ${m.sender?.name || m.fromName} (${m.sender?.personaLabel || m.sender?.persona || ''}): ${m.text || (m.imageUrl ? `[image] ${m.imageUrl}` : '')}${m.audioUrl ? ` [audio] ${m.audioUrl}` : ''}`),
        ].join('\n');
        const blob = new Blob([transcript], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `chat_${action.room.id.replace(/[^a-zA-Z0-9_-]/g, '_')}.txt`;
        a.click();
        URL.revokeObjectURL(url);
        onDone('Chat transcript exported and logged in Audit Log.');
      }
      onClose();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        {action.type === 'mute' && action.mute && (
          <label className="block text-xs font-semibold text-slate-700">
            Mute duration (hours)
            <input type="number" min={1} max={720} value={hours} onChange={(e) => setHours(e.target.value)} className="input-field mt-1" />
          </label>
        )}
        <label className="block text-xs font-semibold text-slate-700">
          Reason (recorded in Audit Log)
          <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className="input-field mt-1" placeholder="e.g. dispute evidence review, abusive language…" />
        </label>
        {error && <p className="text-xs text-red-600" role="alert">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="btn-ghost !py-2 text-xs">Cancel</button>
          <button type="submit" disabled={busy} className="btn-primary !py-2 text-xs">{busy ? 'Working…' : 'Confirm'}</button>
        </div>
      </form>
    </Modal>
  );
}

function ChatThreadModal({
  room,
  onClose,
  onChanged,
}: {
  room: ChatRoom;
  onClose: () => void;
  onChanged: (message: string) => void;
}) {
  const [current, setCurrent] = useState<ChatRoom>(room);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await chatApi.messages(room.id, { page: 1, pageSize: 200, order: 'asc' });
      setCurrent(res.room);
      setMessages(res.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not load messages.');
    } finally {
      setLoading(false);
    }
  }, [room.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const parties = [current.farmerParty, current.otherParty].filter((p) => p?.id);

  return (
    <Modal title={`Chat — ${current.farmerParty.name || 'User'} ↔ ${current.otherParty.name || 'User'}`} onClose={onClose} wide>
      <div className="space-y-3">
        <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-800">{current.kindLabel ?? current.kind}</span>
            {current.crop && <span className="font-semibold text-slate-800">Topic: {current.crop}</span>}
            {current.sealed && <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-red-700">Sealed (read-only)</span>}
          </div>
          <p className="mt-1.5">
            <strong>{current.farmerParty.name}</strong> ({current.farmerParty.personaLabel}) {current.farmerParty.phone ? `· ${current.farmerParty.phone}` : ''}
            {' '}↔{' '}
            <strong>{current.otherParty.name}</strong> ({current.otherParty.personaLabel}) {current.otherParty.phone ? `· ${current.otherParty.phone}` : ''}
          </p>
          {current.sealReason && <p className="mt-1 text-red-600">Seal reason: {current.sealReason}</p>}
          <p className="mt-1 text-[10px] text-slate-400">Room ID: {current.id} · Viewing this thread is recorded in the Audit Log.</p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setPending({ type: 'seal', room: current, sealed: !current.sealed })} className={current.sealed ? 'btn-ghost !py-1.5 text-xs' : 'btn-danger !py-1.5 text-xs'}>
            {current.sealed ? 'Unseal room' : 'Seal room'}
          </button>
          {parties.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPending({ type: 'mute', party: p, mute: !isMuted(p) })}
              className="btn-ghost !py-1.5 text-xs"
            >
              {isMuted(p) ? `Unmute ${p.name || p.personaLabel}` : `Mute ${p.name || p.personaLabel}`}
            </button>
          ))}
          <button type="button" onClick={() => setPending({ type: 'export', room: current })} className="btn-ghost !py-1.5 text-xs">
            Export chat
          </button>
        </div>

        <div className="max-h-80 space-y-2.5 overflow-y-auto rounded-xl border border-slate-100 bg-slate-50/50 p-3">
          {loading ? (
            <p className="py-6 text-center text-xs text-slate-400">Loading messages…</p>
          ) : error ? (
            <p className="py-6 text-center text-xs text-red-600">{error}</p>
          ) : messages.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">No messages in this conversation yet.</p>
          ) : (
            messages.map((m) => {
              const fromFarmer = m.fromId === current.farmerParty.id;
              return (
                <div key={m.id} className={`flex ${fromFarmer ? 'justify-start' : 'justify-end'}`}>
                  <div className={`max-w-[78%] rounded-2xl px-3 py-2 text-xs shadow-sm ${fromFarmer ? 'rounded-tl-sm bg-white text-slate-800' : 'rounded-tr-sm bg-emerald-600 text-white'}`}>
                    <p className={`text-[10px] font-bold ${fromFarmer ? 'text-emerald-700' : 'text-emerald-100'}`}>
                      {m.sender?.name || m.fromName || m.fromId} · {m.sender?.personaLabel || m.sender?.persona || ''}
                    </p>
                    {m.text && <p className="mt-0.5 whitespace-pre-wrap break-words">{m.text}</p>}
                    {m.imageUrl && (
                      <a href={m.imageUrl} target="_blank" rel="noreferrer" className="mt-1 block">
                        <img src={m.imageUrl} alt="Chat attachment" className="max-h-40 rounded-lg object-cover" />
                      </a>
                    )}
                    {m.audioUrl && <audio controls src={m.audioUrl} className="mt-1 h-8 max-w-full" />}
                    <p className={`mt-1 text-[9px] ${fromFarmer ? 'text-slate-400' : 'text-emerald-100'}`}>{fmtDateTime(m.createdAt)}</p>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {pending && (
        <ActionReasonModal
          action={pending}
          onClose={() => setPending(null)}
          onDone={(msg) => {
            onChanged(msg);
            void load();
          }}
        />
      )}
    </Modal>
  );
}

export default function ChatLogsPanel({
  userId = '',
  onlyFarmers = false,
  partyPersona = '',
  compact = false,
}: {
  userId?: string;
  onlyFarmers?: boolean;
  /** Scope to rooms where either party has this persona (hides the persona dropdown). */
  partyPersona?: string;
  compact?: boolean;
}) {
  const [data, setData] = useState<ChatRoomsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [persona, setPersona] = useState('');
  const [kind, setKind] = useState('');
  const [sealed, setSealed] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<ChatRoom | null>(null);
  const pageSize = compact ? 5 : 20;

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      setData(await chatApi.rooms({ userId, onlyFarmers, partyPersona, persona, kind, sealed, search, page, pageSize }));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not load chat logs.');
    } finally {
      setLoading(false);
    }
  }, [userId, onlyFarmers, partyPersona, persona, kind, sealed, search, page, pageSize]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), search ? 300 : 0);
    return () => clearTimeout(timer);
  }, [load, search]);

  useEffect(() => {
    const timer = setInterval(() => void load(true), 15000);
    return () => clearInterval(timer);
  }, [load]);

  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / pageSize));

  const columns: Column<ChatRoom>[] = [
    {
      key: 'parties',
      label: onlyFarmers ? 'Farmer ↔ Other user' : 'Participants',
      sortable: false,
      render: (r) => (
        <div>
          <p className="font-semibold text-slate-900">
            {r.farmerParty.name || r.farmerParty.id}
            <span className="mx-1 text-slate-400">↔</span>
            {r.otherParty.name || r.otherParty.id}
          </p>
          <p className="text-[11px] text-slate-400">
            {r.farmerParty.personaLabel} · {r.otherParty.personaLabel}
            {r.otherParty.phone ? ` · ${r.otherParty.phone}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'kind',
      label: 'Type / Topic',
      sortable: false,
      render: (r) => (
        <div>
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-600">{r.kindLabel ?? r.kind}</span>
          {r.crop && <p className="mt-0.5 text-xs capitalize text-slate-600">{r.crop}</p>}
        </div>
      ),
    },
    {
      key: 'lastMessageText',
      label: 'Last message',
      sortable: false,
      render: (r) => (
        <div className="max-w-56">
          <p className="truncate text-xs text-slate-700" title={r.lastMessageText}>{r.lastMessageText || '—'}</p>
          <p className="text-[10px] text-slate-400">{fmtDateTime(r.lastMessageAt || r.createdAt)}</p>
        </div>
      ),
    },
    {
      key: 'messageCount',
      label: 'Msgs',
      sortable: false,
      render: (r) => <span className="text-xs text-slate-600">{fmtNum(r.messageCount ?? 0)}</span>,
    },
    {
      key: 'sealed',
      label: 'Status',
      sortable: false,
      render: (r) => (
        <div className="flex flex-wrap gap-1">
          {r.sealed ? (
            <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-red-700">Sealed</span>
          ) : (
            <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-800">Active</span>
          )}
          {r.hasMutedParty && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-800">Muted</span>}
        </div>
      ),
    },
    {
      key: '__open',
      label: '',
      sortable: false,
      render: (r) => (
        <button type="button" onClick={() => setSelected(r)} className="rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100">
          View chat
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      {!compact && data && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiStat label="Conversations" value={fmtNum(data.kpis.totalChats)} icon="💬" />
          <KpiStat label="Active chats" value={fmtNum(data.kpis.activeChats)} icon="⚡" />
          <KpiStat label="Sealed (dispute / admin)" value={fmtNum(data.kpis.sealedChats)} tone={data.kpis.sealedChats ? 'danger' : 'default'} icon="🔒" />
          <KpiStat label="Total messages" value={fmtNum(data.kpis.messagesTotal)} icon="✉️" />
        </div>
      )}

      {notice && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800" role="status">{notice}</p>}

      <div className="card flex flex-wrap items-center gap-2 p-3">
        <input
          type="search"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          placeholder="Search name, phone, crop, message…"
          className="input-field !w-56 !py-1.5 text-xs"
          aria-label="Search chats"
        />
        {onlyFarmers && (
          <select value={persona} onChange={(e) => { setPersona(e.target.value); setPage(1); }} className="input-field !w-44 !py-1.5 text-xs" aria-label="Other user persona">
            <option value="">Other persona: all</option>
            {(data?.personaOptions ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        )}
        <select value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }} className="input-field !w-40 !py-1.5 text-xs" aria-label="Chat type">
          <option value="">Type: all</option>
          <option value="direct">Direct inquiry</option>
          <option value="offer">Price offer</option>
          <option value="purchase">Produce deal</option>
          <option value="transport">Transport trip</option>
          <option value="batch">Course batch</option>
        </select>
        <select value={sealed} onChange={(e) => { setSealed(e.target.value); setPage(1); }} className="input-field !w-36 !py-1.5 text-xs" aria-label="Chat status">
          <option value="">Status: all</option>
          <option value="false">Active</option>
          <option value="true">Sealed</option>
        </select>
        <button type="button" onClick={() => void load(true)} className="btn-ghost !py-1.5 text-xs">Refresh</button>
        <span className="ml-auto text-xs text-slate-400">{data?.total ?? 0} conversation{(data?.total ?? 0) === 1 ? '' : 's'}</span>
      </div>

      <div className="card p-4">
        <DataTable
          columns={columns}
          rows={data?.rows ?? []}
          rowKey={(r) => r.id}
          loading={loading}
          error={error}
          empty="No chat conversations found yet."
          minWidth={compact ? 680 : 860}
          onRowClick={(r) => setSelected(r)}
        />
        {totalPages > 1 && (
          <div className="mt-3 flex items-center justify-end gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
            <button type="button" className="btn-ghost !px-3 !py-1 disabled:opacity-40" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>← Prev</button>
            <span>Page {page} / {totalPages}</span>
            <button type="button" className="btn-ghost !px-3 !py-1 disabled:opacity-40" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>Next →</button>
          </div>
        )}
      </div>

      {selected && (
        <ChatThreadModal
          room={selected}
          onClose={() => setSelected(null)}
          onChanged={(msg) => {
            setNotice(msg);
            void load(true);
          }}
        />
      )}
    </div>
  );
}
