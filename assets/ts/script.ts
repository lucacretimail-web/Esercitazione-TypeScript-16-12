// SportsHub (Controller): legge gli eventi, chiama il modello e ridisegna la vista; è un modulo ES, va servito via HTTP.
// Ordine: elementi, stato, ridisegno, richieste, azioni, init… nell'ordine della pagina
import { SportsDbApi, type ApiError } from './modello/api.js';
import { FavoriteTeams } from './modello/preferiti.js';
import { Match } from './modello/partita.js';
import type { Team } from './modello/squadra.js';
import { renderFavorites, renderResults, focusFavoriteButton, type SearchState, type TeamFilters } from './vista/squadre.js';
import { renderAgenda, renderDetail, type AgendaState, type Column, type DetailState } from './vista/partite.js';
import { fillMatchModal } from './vista/modale.js';
import { announce, byId } from './vista/comune.js';

// Attesa dopo l'ultimo tasto prima di cercare: 400 ms, come chiede la consegna
const SEARCH_DEBOUNCE_MS = 400;
const api = new SportsDbApi();

// Elementi della pagina: ogni id compare solo qui; fra <> il tipo, dove servono proprietà che un elemento qualunque non ha
const elements = {
  searchForm: byId<HTMLFormElement>('search-form'),
  searchInput: byId<HTMLInputElement>('search-input'),
  sportFilter: byId<HTMLFormElement>('sport-filter'),
  favorites: { title: byId('favorites-title'), status: byId('favorites-status'), list: byId('favorites-list') },
  agenda: { section: byId('agenda'), status: byId('agenda-status'), list: byId('agenda-list') },
  results: { status: byId('results-status'), list: byId('results-list') },
  detail: {
    section: byId('detail'),
    title: byId('detail-title'),
    next: { status: byId('next-status'), list: byId('next-list') },
    last: { status: byId('last-status'), list: byId('last-list') },
  },
  modal: { root: byId('match-modal'), title: byId('match-modal-title'), body: byId('match-modal-body') },
};

// Stato fatto di unioni, così non esistono combinazioni impossibili: i tipi di search, agenda e detail stanno nella vista
// che li disegna; agenda è null senza preferiti, detail finché non si apre una squadra; sport '' vale tutti
interface State {
  favorites: FavoriteTeams;
  sport: string;
  search: SearchState;
  agenda: AgendaState | null;
  detail: DetailState | null;
}
const state: State = { favorites: FavoriteTeams.load(), sport: '', search: { status: 'idle' }, agenda: null, detail: null };
// Richieste annullabili: la ricerca, l'agenda e le partite del pannello
interface Aborts {
  search: AbortController | null;
  agenda: AbortController | null;
  detail: AbortController | null;
}
const aborts: Aborts = { search: null, agenda: null, detail: null };
// Filtri delle card: sport scelto (con «Tutti» passano tutte) e squadra già nei preferiti
const teamFilters: TeamFilters = {
  isVisible: (team) => !state.sport || team.sport === state.sport,
  isFavorite: (team) => state.favorites.has(team.id),
};

// Cambio di ogni parte dello stato, con il suo ridisegno: il disegno dipende solo dallo stato.
// Una funzione per parte, così TypeScript controlla che ognuna riceva il suo tipo
const renderSearch = (): void => renderResults(elements.results, state.search, teamFilters);

function setSearch(search: SearchState): void {
  state.search = search;
  console.log('[stato] search:', search);
  renderSearch();
}

function setAgenda(agenda: AgendaState | null): void {
  state.agenda = agenda;
  console.log('[stato] agenda:', agenda);
  renderAgenda(elements.agenda, agenda);
}

function setDetail(detail: DetailState): void {
  state.detail = detail;
  console.log('[stato] detail:', detail);
  renderDetail(elements.detail, detail);
}

// Elenchi: preferiti e risultati insieme, perché il pulsante dei risultati dipende dai preferiti e il filtro da entrambi
function renderTeams(): void {
  renderFavorites(elements.favorites, state.favorites.list, teamFilters.isVisible);
  renderSearch();
}

// Nuova richiesta per una parte: annulla la vecchia ancora in corso e dà il segnale della nuova
function restart(key: keyof Aborts): AbortSignal {
  const controller = new AbortController();
  aborts[key]?.abort();
  aborts[key] = controller;
  return controller.signal;
}

// Cerca: una ricerca superata da una più nuova (AbortError, riconosciuto dal nome) non mostra niente
async function runSearch(query: string): Promise<void> {
  const { search } = state;
  if (search.status !== 'idle' && search.status !== 'error' && search.query === query) return console.log('[ricerca] già in corso o mostrata:', query);
  const signal = restart('search');
  setSearch({ status: 'loading', query });
  try {
    setSearch({ status: 'ok', query, teams: await api.searchTeams(query, { signal }) });
  } catch (caught) {
    // In un catch il valore è unknown: di solito è un ApiError, ma con Partial nessun campo si dà per certo
    const error = caught as Partial<ApiError>;
    if (error.name === 'AbortError') return console.log('[ricerca] superata da una più nuova:', query);
    console.error('[ricerca] errore:', error.code ?? error);
    setSearch({ status: 'error', query, error });
  }
}

// Colonna dal risultato di allSettled: le partite in ordine, oppure l'errore
function toColumn(settled: PromiseSettledResult<Match[]>, compare: (a: Match, b: Match) => number): Column {
  if (settled.status === 'fulfilled') return { status: 'ok', matches: settled.value.toSorted(compare) };
  console.error('[pannello] errore:', settled.reason.code ?? settled.reason);
  return { status: 'error', error: settled.reason };
}

// Apri squadra: colonne in caricamento, focus sul titolo, le due chiamate insieme (se una fallisce l'altra resta);
// prossimi eventi dal più vicino, ultimi risultati dal più recente
async function openTeam(team: Team): Promise<void> {
  console.log('[pannello] apro:', team.name);
  const signal = restart('detail');
  setDetail({ team, next: { status: 'loading' }, last: { status: 'loading' } });
  elements.detail.title.focus();
  const [next, last] = await Promise.allSettled([api.getNextMatches(team.id, { signal }), api.getLastMatches(team.id, { signal })]);
  if (signal.aborted) return;
  setDetail({ team, next: toColumn(next, Match.byKickoff), last: toColumn(last, (a, b) => Match.byKickoff(b, a)) });
}

// Agenda: la prossima partita di ogni preferito, chieste insieme (tetto e cache dell'API fanno da freno), unite per id
// (due preferiti che giocano tra loro) e in ordine di data; le squadre che non arrivano diventano l'avviso
async function loadAgenda(): Promise<void> {
  const teams = state.favorites.list;
  const signal = restart('agenda');
  if (!teams.length) return setAgenda(null);
  if (state.agenda?.status !== 'ok') setAgenda({ status: 'loading' });
  const settled = await Promise.allSettled(teams.map((team) => api.getNextMatches(team.id, { signal })));
  if (signal.aborted) return;
  const matches = new Map<string, Match>(settled.flatMap((result) => (result.status === 'fulfilled' ? result.value : [])).map((match) => [match.id, match]));
  const error: Partial<ApiError> | null = settled.find((result) => result.status === 'rejected')?.reason ?? null;
  if (!matches.size && error) return setAgenda({ status: 'error', error });
  setAgenda({ status: 'ok', matches: [...matches.values()].sort(Match.byKickoff), error });
}

// Aggiungi ai preferiti: elenchi ridisegnati, focus sul pulsante (ora «Già nei preferiti»), annuncio, agenda aggiornata
function addFavorite(team: Team): void {
  if (!state.favorites.add(team)) return;
  renderTeams();
  focusFavoriteButton(elements.results.list, team.id);
  announce(`${team.name} aggiunta ai preferiti`);
  loadAgenda();
}

// Togli dai preferiti: il pulsante cliccato sparisce, quindi il focus va sul titolo dei preferiti
function removeFavorite(team: Team): void {
  if (!state.favorites.remove(team.id)) return;
  renderTeams();
  elements.favorites.title.focus();
  announce(`${team.name} tolta dai preferiti`);
  loadAgenda();
}

// Azioni sulle card (data-action), e squadre e partite già caricate cercate per id: solo lo stato 'ok' ha teams e matches
const TEAM_ACTIONS = new Map<string, (team: Team) => void>([['open', openTeam], ['add', addFavorite], ['remove', removeFavorite]]);
const findTeam = (id: string): Team | undefined =>
  state.favorites.get(id) ?? (state.search.status === 'ok' ? state.search.teams.find((team) => team.id === id) : undefined);
const findMatch = (id: string | undefined): Match | undefined => [state.detail?.next, state.detail?.last, state.agenda]
  .flatMap((column) => (column?.status === 'ok' ? column.matches : [])).find((match) => match.id === id);

// Clic delegato sulle card: la squadra da data-team-id, l'azione da data-action; instanceof perché il bersaglio di un evento,
// per TypeScript, può anche non essere un elemento
function handleTeamClick(event: Event): void {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest<HTMLElement>('[data-action]');
  const action = button?.dataset.action;
  const teamId = button?.closest<HTMLElement>('[data-team-id]')?.dataset.teamId;
  const team = teamId && findTeam(teamId);
  if (!action || !team) return;
  console.log('[card] clic:', action, team.name);
  TEAM_ACTIONS.get(action)?.(team);
}

// Ricerca: subito con «Cerca» o Invio, oppure 400 ms dopo l'ultimo tasto; il campo vuoto riporta il messaggio iniziale;
// il minimo di lettere sta solo nell'HTML (minlength)
function initSearch(): void {
  let debounceTimer: number | undefined;
  const readQuery = (): string => elements.searchInput.value.trim().replace(/\s+/g, ' ');
  const longEnough = (query: string): boolean => query.length >= elements.searchInput.minLength;
  elements.searchInput.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    const query = readQuery();
    if (!query) {
      aborts.search?.abort();
      return setSearch({ status: 'idle' });
    }
    if (longEnough(query)) debounceTimer = setTimeout(() => runSearch(query), SEARCH_DEBOUNCE_MS);
  });
  elements.searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    clearTimeout(debounceTimer);
    const query = readQuery();
    console.log('[ricerca] invio:', query);
    if (longEnough(query)) runSearch(query);
  });
}

// Filtro per sport, senza richieste; il valore iniziale si legge dal form perché il browser può ricordarlo;
// «as» perché TypeScript non legge l'HTML: non sa che «sport» è un gruppo di radio
function initSportFilter(): void {
  const readSport = (): string => (elements.sportFilter.elements.namedItem('sport') as RadioNodeList).value;
  state.sport = readSport();
  elements.sportFilter.addEventListener('change', () => {
    state.sport = readSport();
    console.log('[filtro] sport:', state.sport || 'tutti');
    renderTeams();
  });
}

// Preferiti: le card salvate subito all'avvio; clic su «Rimuovi» e sul nome
function initFavorites(): void {
  renderFavorites(elements.favorites, state.favorites.list, teamFilters.isVisible);
  elements.favorites.list.addEventListener('click', handleTeamClick);
}

// Squadre trovate: messaggio iniziale; clic su «Aggiungi» e sul nome
function initResults(): void {
  renderSearch();
  elements.results.list.addEventListener('click', handleTeamClick);
}

// Evento di Bootstrap: un Event con in più il pulsante che ha aperto la modale; si descrive qui perché Bootstrap arriva dalla CDN
interface ModalShowEvent extends Event {
  relatedTarget: HTMLElement | null;
}

// Modale: la apre Bootstrap dal pulsante della voce (data-bs-toggle); qui si riempie con la partita già caricata
function initMatchModal(): void {
  elements.modal.root.addEventListener('show.bs.modal', (event) => {
    const { relatedTarget } = event as ModalShowEvent;
    const match = findMatch(relatedTarget?.dataset.matchId);
    if (!match) return event.preventDefault();
    console.log('[modale] apro:', match.name);
    fillMatchModal(elements.modal, match);
  });
}

// Avvio, nell'ordine della pagina; l'agenda si carica subito dai preferiti salvati
console.log('[avvio] SportsHub');
initSearch();
initSportFilter();
initFavorites();
loadAgenda();
initResults();
initMatchModal();
