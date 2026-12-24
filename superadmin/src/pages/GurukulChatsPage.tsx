import { Link } from 'react-router-dom';
import ChatLogsPanel from '../components/ChatLogsPanel';
import PersonaToolbar from '../components/PersonaToolbar';

export default function GurukulChatsPage() {
  return (
    <div className="animate-fade-in space-y-4">
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">
          <Link to="/personas/gurukul-instructor" className="hover:underline">Gurukul Instructor</Link> / feature view
        </p>
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Chats</h1>
        <p className="mt-1 text-sm text-slate-500">
          Chat conversations where a Gurukul Instructor is one of the parties — open a conversation to inspect messages, seal a room, mute a user, or export a transcript (all actions are audit-logged).
        </p>
      </div>
      <PersonaToolbar personaKey="gurukulInstructor" activeView="chats" />
      <ChatLogsPanel partyPersona="instructor,teacher" />
    </div>
  );
}
