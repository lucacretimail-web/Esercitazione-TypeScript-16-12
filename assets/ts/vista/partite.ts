// Partite (Vista): l'agenda dei preferiti e il pannello della squadra; legge solo i getter di Match (score è null per le
// partite da giocare, e il badge si toglie); le partite arrivano già in ordine dal controller
import { byId, cloneTemplate, fillFields, findIn, showLoading, showMessage, showError, type ListElements } from './comune.js';
import type { ApiError } from '../modello/api.js';
import type { Match, Score } from '../modello/partita.js';
import type { Team } from '../modello/squadra.js';

// Stato di una colonna: un'unione di oggetti distinti da status, così matches c'è solo con 'ok' ed error solo con 'error'
export type Column =
  | { status: 'loading' }
  | { status: 'ok'; matches: Match[] }
  | { status: 'error'; error: Partial<ApiError> };

// Stato dell'agenda: come una colonna, ma con 'ok' può avere anche l'errore delle squadre che non si sono caricate
export type AgendaState =
  | { status: 'loading' }
  | { status: 'ok'; matches: Match[]; error: Partial<ApiError> | null }
  | { status: 'error'; error: Partial<ApiError> };

// Stato del pannello: la squadra scelta e le sue due colonne
export interface DetailState {
  team: Team;
  next: Column;
  last: Column;
}

// Elementi della pagina che agenda e pannello riempiono
interface AgendaElements extends ListElements {
  section: HTMLElement;
}

interface DetailElements {
  section: HTMLElement;
  title: HTMLElement;
  next: ListElements;
  last: ListElements;
}

// Testi di una colonna
interface ColumnTexts {
  loading: string;
  empty: string;
}

const matchTemplate = byId<HTMLTemplateElement>('match-template');
// Data gg/mm/aaaa nel fuso di chi guarda e punteggio «3 – 1» col trattino medio, come nel riferimento (li usa anche la modale)
export const DATE_FORMAT = new Intl.DateTimeFormat('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' });
export const formatScore = ({ home, away }: Score): string => `${home} – ${away}`;

// Testi delle colonne del pannello e dell'agenda: mentre si caricano e quando sono vuote
const COLUMN_TEXTS = {
  next: { loading: 'Carico i prossimi eventi…', empty: 'Nessun evento in programma' },
  last: { loading: 'Carico gli ultimi risultati…', empty: 'Nessun risultato recente' },
};
const AGENDA_TEXTS = { loading: 'Carico i prossimi appuntamenti…', empty: 'Nessun appuntamento in programma per le tue squadre.' };

// Stato di una colonna: spinner, errore, messaggio se è vuota, niente se ci sono partite.
// È uno switch e non una tabella perché in ogni case TypeScript sa quali campi ha column
function showColumnStatus(status: HTMLElement, column: Column, texts: ColumnTexts): void {
  switch (column.status) {
    case 'loading':
      showLoading(status, texts.loading);
      break;
    case 'error':
      showError(status, column.error);
      break;
    case 'ok':
      if (column.matches.length) status.replaceChildren();
      else showMessage(status, texts.empty);
      break;
  }
}

// Voce partita: data, «Casa vs Trasferta» e punteggio (senza badge se non è giocata); data-match-id dice cosa aprire nella modale
function createMatchItem(match: Match): HTMLElement {
  const item = cloneTemplate(matchTemplate);
  const { kickoff, score } = match;
  findIn(item, '.match__open').dataset.matchId = match.id;
  fillFields(item, { date: DATE_FORMAT.format(kickoff), name: match.name, score: score && formatScore(score) });
  findIn<HTMLTimeElement>(item, '.match__date').dateTime = kickoff.toISOString();
  if (!score) findIn(item, '.match__score').remove();
  return item;
}

// Colonna: lo stato sopra, le partite sotto quando sono arrivate
function renderColumn({ status, list }: ListElements, column: Column, texts: ColumnTexts): void {
  showColumnStatus(status, column, texts);
  const matches = column.status === 'ok' ? column.matches : [];
  list.replaceChildren(...matches.map((match) => createMatchItem(match)));
}

// Agenda: nascosta senza preferiti (null); se alcune squadre non si sono caricate, sopra le partite arrivate c'è l'avviso
export function renderAgenda({ section, status, list }: AgendaElements, agenda: AgendaState | null): void {
  section.hidden = !agenda;
  if (!agenda) return;
  renderColumn({ status, list }, agenda, AGENDA_TEXTS);
  if (agenda.status === 'ok' && agenda.error) showError(status, agenda.error);
}

// Pannello: titolo con il nome della squadra e le due colonne, ognuna con il suo stato
export function renderDetail(elements: DetailElements, detail: DetailState): void {
  elements.section.hidden = false;
  elements.title.textContent = detail.team.name;
  renderColumn(elements.next, detail.next, COLUMN_TEXTS.next);
  renderColumn(elements.last, detail.last, COLUMN_TEXTS.last);
}
