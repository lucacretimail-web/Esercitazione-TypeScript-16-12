// SportsHub (Controller): legge gli eventi, chiama il modello e ridisegna la vista; è un modulo ES, va servito via HTTP.
// Ordine: elementi, stato, ridisegno, richieste, azioni, init… nell'ordine della pagina
import { SportsDbApi } from './modello/api.js';
import { FavoriteTeams } from './modello/preferiti.js';
import { Match } from './modello/partita.js';
import { renderFavorites, renderResults, focusFavoriteButton } from './vista/squadre.js';
import { renderAgenda, renderDetail } from './vista/partite.js';
import { fillMatchModal } from './vista/modale.js';
import { announce, byId } from './vista/comune.js';
// Attesa dopo l'ultimo tasto prima di cercare: 400 ms, come chiede la consegna
const SEARCH_DEBOUNCE_MS = 400;
const api = new SportsDbApi();
// Elementi della pagina: ogni id compare solo qui; fra <> il tipo, dove servono proprietà che un elemento qualunque non ha
const elements = {
    searchForm: byId('search-form'),
    searchInput: byId('search-input'),
    sportFilter: byId('sport-filter'),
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
const state = { favorites: FavoriteTeams.load(), sport: '', search: { status: 'idle' }, agenda: null, detail: null };
const aborts = { search: null, agenda: null, detail: null };
// Filtri delle card: sport scelto (con «Tutti» passano tutte) e squadra già nei preferiti
const teamFilters = {
    isVisible: (team) => !state.sport || team.sport === state.sport,
    isFavorite: (team) => state.favorites.has(team.id),
};
// Cambio di ogni parte dello stato, con il suo ridisegno: il disegno dipende solo dallo stato.
// Una funzione per parte, così TypeScript controlla che ognuna riceva il suo tipo
const renderSearch = () => renderResults(elements.results, state.search, teamFilters);
function setSearch(search) {
    state.search = search;
    console.log('[stato] search:', search);
    renderSearch();
}
function setAgenda(agenda) {
    state.agenda = agenda;
    console.log('[stato] agenda:', agenda);
    renderAgenda(elements.agenda, agenda);
}
function setDetail(detail) {
    state.detail = detail;
    console.log('[stato] detail:', detail);
    renderDetail(elements.detail, detail);
}
// Elenchi: preferiti e risultati insieme, perché il pulsante dei risultati dipende dai preferiti e il filtro da entrambi
function renderTeams() {
    renderFavorites(elements.favorites, state.favorites.list, teamFilters.isVisible);
    renderSearch();
}
// Nuova richiesta per una parte: annulla la vecchia ancora in corso e dà il segnale della nuova
function restart(key) {
    const controller = new AbortController();
    aborts[key]?.abort();
    aborts[key] = controller;
    return controller.signal;
}
// Cerca: una ricerca superata da una più nuova (AbortError, riconosciuto dal nome) non mostra niente
async function runSearch(query) {
    const { search } = state;
    if (search.status !== 'idle' && search.status !== 'error' && search.query === query)
        return console.log('[ricerca] già in corso o mostrata:', query);
    const signal = restart('search');
    setSearch({ status: 'loading', query });
    try {
        setSearch({ status: 'ok', query, teams: await api.searchTeams(query, { signal }) });
    }
    catch (caught) {
        // In un catch il valore è unknown: di solito è un ApiError, ma con Partial nessun campo si dà per certo
        const error = caught;
        if (error.name === 'AbortError')
            return console.log('[ricerca] superata da una più nuova:', query);
        console.error('[ricerca] errore:', error.code ?? error);
        setSearch({ status: 'error', query, error });
    }
}
// Colonna dal risultato di allSettled: le partite in ordine, oppure l'errore
function toColumn(settled, compare) {
    if (settled.status === 'fulfilled')
        return { status: 'ok', matches: settled.value.toSorted(compare) };
    console.error('[pannello] errore:', settled.reason.code ?? settled.reason);
    return { status: 'error', error: settled.reason };
}
// Apri squadra: colonne in caricamento, focus sul titolo, le due chiamate insieme (se una fallisce l'altra resta);
// prossimi eventi dal più vicino, ultimi risultati dal più recente
async function openTeam(team) {
    console.log('[pannello] apro:', team.name);
    const signal = restart('detail');
    setDetail({ team, next: { status: 'loading' }, last: { status: 'loading' } });
    elements.detail.title.focus();
    const [next, last] = await Promise.allSettled([api.getNextMatches(team.id, { signal }), api.getLastMatches(team.id, { signal })]);
    if (signal.aborted)
        return;
    setDetail({ team, next: toColumn(next, Match.byKickoff), last: toColumn(last, (a, b) => Match.byKickoff(b, a)) });
}
// Agenda: la prossima partita di ogni preferito, chieste insieme (tetto e cache dell'API fanno da freno), unite per id
// (due preferiti che giocano tra loro) e in ordine di data; le squadre che non arrivano diventano l'avviso
async function loadAgenda() {
    const teams = state.favorites.list;
    const signal = restart('agenda');
    if (!teams.length)
        return setAgenda(null);
    if (state.agenda?.status !== 'ok')
        setAgenda({ status: 'loading' });
    const settled = await Promise.allSettled(teams.map((team) => api.getNextMatches(team.id, { signal })));
    if (signal.aborted)
        return;
    const matches = new Map(settled.flatMap((result) => (result.status === 'fulfilled' ? result.value : [])).map((match) => [match.id, match]));
    const error = settled.find((result) => result.status === 'rejected')?.reason ?? null;
    if (!matches.size && error)
        return setAgenda({ status: 'error', error });
    setAgenda({ status: 'ok', matches: [...matches.values()].sort(Match.byKickoff), error });
}
// Aggiungi ai preferiti: elenchi ridisegnati, focus sul pulsante (ora «Già nei preferiti»), annuncio, agenda aggiornata
function addFavorite(team) {
    if (!state.favorites.add(team))
        return;
    renderTeams();
    focusFavoriteButton(elements.results.list, team.id);
    announce(`${team.name} aggiunta ai preferiti`);
    loadAgenda();
}
// Togli dai preferiti: il pulsante cliccato sparisce, quindi il focus va sul titolo dei preferiti
function removeFavorite(team) {
    if (!state.favorites.remove(team.id))
        return;
    renderTeams();
    elements.favorites.title.focus();
    announce(`${team.name} tolta dai preferiti`);
    loadAgenda();
}
// Azioni sulle card (data-action), e squadre e partite già caricate cercate per id: solo lo stato 'ok' ha teams e matches
const TEAM_ACTIONS = new Map([['open', openTeam], ['add', addFavorite], ['remove', removeFavorite]]);
const findTeam = (id) => state.favorites.get(id) ?? (state.search.status === 'ok' ? state.search.teams.find((team) => team.id === id) : undefined);
const findMatch = (id) => [state.detail?.next, state.detail?.last, state.agenda]
    .flatMap((column) => (column?.status === 'ok' ? column.matches : [])).find((match) => match.id === id);
// Clic delegato sulle card: la squadra da data-team-id, l'azione da data-action; instanceof perché il bersaglio di un evento,
// per TypeScript, può anche non essere un elemento
function handleTeamClick(event) {
    if (!(event.target instanceof Element))
        return;
    const button = event.target.closest('[data-action]');
    const action = button?.dataset.action;
    const teamId = button?.closest('[data-team-id]')?.dataset.teamId;
    const team = teamId && findTeam(teamId);
    if (!action || !team)
        return;
    console.log('[card] clic:', action, team.name);
    TEAM_ACTIONS.get(action)?.(team);
}
// Ricerca: subito con «Cerca» o Invio, oppure 400 ms dopo l'ultimo tasto; il campo vuoto riporta il messaggio iniziale;
// il minimo di lettere sta solo nell'HTML (minlength)
function initSearch() {
    let debounceTimer;
    const readQuery = () => elements.searchInput.value.trim().replace(/\s+/g, ' ');
    const longEnough = (query) => query.length >= elements.searchInput.minLength;
    elements.searchInput.addEventListener('input', () => {
        clearTimeout(debounceTimer);
        const query = readQuery();
        if (!query) {
            aborts.search?.abort();
            return setSearch({ status: 'idle' });
        }
        if (longEnough(query))
            debounceTimer = setTimeout(() => runSearch(query), SEARCH_DEBOUNCE_MS);
    });
    elements.searchForm.addEventListener('submit', (event) => {
        event.preventDefault();
        clearTimeout(debounceTimer);
        const query = readQuery();
        console.log('[ricerca] invio:', query);
        if (longEnough(query))
            runSearch(query);
    });
}
// Filtro per sport, senza richieste; il valore iniziale si legge dal form perché il browser può ricordarlo;
// «as» perché TypeScript non legge l'HTML: non sa che «sport» è un gruppo di radio
function initSportFilter() {
    const readSport = () => elements.sportFilter.elements.namedItem('sport').value;
    state.sport = readSport();
    elements.sportFilter.addEventListener('change', () => {
        state.sport = readSport();
        console.log('[filtro] sport:', state.sport || 'tutti');
        renderTeams();
    });
}
// Preferiti: le card salvate subito all'avvio; clic su «Rimuovi» e sul nome
function initFavorites() {
    renderFavorites(elements.favorites, state.favorites.list, teamFilters.isVisible);
    elements.favorites.list.addEventListener('click', handleTeamClick);
}
// Squadre trovate: messaggio iniziale; clic su «Aggiungi» e sul nome
function initResults() {
    renderSearch();
    elements.results.list.addEventListener('click', handleTeamClick);
}
// Modale: la apre Bootstrap dal pulsante della voce (data-bs-toggle); qui si riempie con la partita già caricata
function initMatchModal() {
    elements.modal.root.addEventListener('show.bs.modal', (event) => {
        const { relatedTarget } = event;
        const match = findMatch(relatedTarget?.dataset.matchId);
        if (!match)
            return event.preventDefault();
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
