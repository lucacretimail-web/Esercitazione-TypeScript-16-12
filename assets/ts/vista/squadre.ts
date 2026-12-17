// Squadre (Vista): le card dei preferiti e dei risultati, filtrate per sport; legge solo i getter di Team,
// la vista non importa il modello
import { byId, cloneTemplate, fillFields, findIn, setBadge, showLoading, showMessage, showError, type ListElements } from './comune.js';
import type { ApiError } from '../modello/api.js';
import type { Team } from '../modello/squadra.js';

// Stato della ricerca: un'unione di oggetti distinti da status, così teams c'è solo con 'ok' ed error solo con 'error'
export type SearchState =
  | { status: 'idle' }
  | { status: 'loading'; query: string }
  | { status: 'ok'; query: string; teams: Team[] }
  | { status: 'error'; query: string; error: Partial<ApiError> };

// Filtri delle card, decisi dal controller: si vede con lo sport scelto? è già nei preferiti?
export interface TeamFilters {
  isVisible: (team: Team) => boolean;
  isFavorite: (team: Team) => boolean;
}

const cardTemplate = byId<HTMLTemplateElement>('team-card-template');

// Pulsante dei preferiti nelle tre versioni del riferimento; il testo nascosto aggiunge la squadra al nome accessibile,
// che comincia con il testo visibile (WCAG 2.5.3); «saved» non ha azione
const FAVORITE_BUTTONS = {
  add: { favoriteIcon: '☆', favoriteLabel: 'Aggiungi ai preferiti', suffix: (name: string) => `: ${name}`, action: 'add' },
  saved: { favoriteIcon: '✓', favoriteLabel: 'Già nei preferiti', suffix: (name: string) => `: ${name}`, action: null },
  remove: { favoriteIcon: '🗑', favoriteLabel: 'Rimuovi', suffix: (name: string) => ` ${name} dai preferiti`, action: 'remove' },
};

// Testi senza card: nessun preferito salvato, o nessuna card dello sport scelto nel filtro
const EMPTY_TEXTS = {
  favorites: 'Non hai ancora salvato nessuna squadra. Cercane una qui sopra e aggiungila ai preferiti.',
  favoritesFiltered: 'Nessuna squadra preferita per questo sport.',
  resultsFiltered: 'La squadra trovata è di un altro sport: scegli «Tutti» nel filtro.',
};

// Riga sopra le card: quante sono e, siccome la chiave gratuita ne dà una sola, come trovare quella giusta
const foundText = (count: number): string => `${count} ${count === 1 ? 'squadra trovata' : 'squadre trovate'}. `
  + 'L\'API gratuita ne mostra una per ricerca: se non è quella giusta, scrivi il nome completo.';

// Stato della sezione risultati, per stato della ricerca; switch come in showColumnStatus, per avere i campi giusti in ogni case
function showSearchStatus(status: HTMLElement, search: SearchState): void {
  switch (search.status) {
    case 'idle':
      showMessage(status, 'Inizia cercando una squadra qui sopra.');
      break;
    case 'loading':
      showLoading(status, `Cerco «${search.query}»…`);
      break;
    case 'error':
      showError(status, search.error);
      break;
    case 'ok':
      showMessage(status, search.teams.length ? foundText(search.teams.length) : `Nessuna squadra trovata per «${search.query}».`);
      break;
  }
}

// Card: data-team-id dice al controller la squadra, data-action cosa farne
function createTeamCard(team: Team, buttonKind: keyof typeof FAVORITE_BUTTONS): HTMLElement {
  const item = cloneTemplate(cardTemplate);
  const button = findIn(item, '.team-card__favorite');
  const { favoriteIcon, favoriteLabel, suffix, action } = FAVORITE_BUTTONS[buttonKind];
  findIn(item, '.team-card').dataset.teamId = team.id;
  fillFields(item, { name: team.name, league: team.league, country: team.country, favoriteIcon, favoriteLabel, favoriteSuffix: suffix(team.name) });
  setBadge(findIn<HTMLImageElement>(item, '.team-card__badge'), team.badge, team.name);
  button.classList.add(`team-card__favorite--${buttonKind}`);
  if (action) button.dataset.action = action;
  else button.setAttribute('aria-disabled', 'true');
  return item;
}

// Preferiti: le card dello sport scelto con «Rimuovi», oppure il messaggio giusto se non ce ne sono
export function renderFavorites({ status, list }: ListElements, teams: Team[], isVisible: TeamFilters['isVisible']): void {
  const visible = teams.filter(isVisible);
  if (visible.length) status.replaceChildren();
  else showMessage(status, teams.length ? EMPTY_TEXTS.favoritesFiltered : EMPTY_TEXTS.favorites);
  list.replaceChildren(...visible.map((team) => createTeamCard(team, 'remove')));
}

// Risultati: lo stato sopra, le card dello sport scelto sotto; isFavorite sceglie «Aggiungi» o «Già nei preferiti»
export function renderResults({ status, list }: ListElements, search: SearchState, { isVisible, isFavorite }: TeamFilters): void {
  const teams = search.status === 'ok' ? search.teams : [];
  const visible = teams.filter(isVisible);
  if (teams.length && !visible.length) showMessage(status, EMPTY_TEXTS.resultsFiltered);
  else showSearchStatus(status, search);
  list.replaceChildren(...visible.map((team) => createTeamCard(team, isFavorite(team) ? 'saved' : 'add')));
}

// Focus sul pulsante dei preferiti di una squadra dopo un ridisegno (l'id ha solo cifre: sicuro nel selettore)
export const focusFavoriteButton = (list: HTMLElement, teamId: string): void =>
  list.querySelector<HTMLElement>(`[data-team-id="${teamId}"] .team-card__favorite`)?.focus();
