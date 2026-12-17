// Preferiti (Modello, OOP): una Map id → Team (composizione, non ereditarietà) salvata nel localStorage a ogni modifica;
// la Map risponde subito a has(id), che chiede ogni card dei risultati, e tiene l'ordine di inserimento
import { readErrorMessage } from './campi.js';
import { Team, type RawTeam } from './squadra.js';

const STORAGE_KEY = 'sportshub-favorites';

export class FavoriteTeams {
  #teams: Map<string, Team>;

  constructor(teams: Team[] = []) { this.#teams = new Map<string, Team>(teams.map((team) => [team.id, team])); }

  // Dal localStorage, un bordo come l'API: ogni voce ripassa da Team.fromApi; con dati rotti si parte senza preferiti
  // (getItem dà null se la chiave non c'è ancora; filter confronta con null, così TypeScript sa che restano solo Team)
  static load(): FavoriteTeams {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') ?? [];
      if (!Array.isArray(saved)) throw new Error('non è una lista');
      const teams = saved.map((raw: RawTeam | null) => Team.fromApi(raw)).filter((team) => team !== null);
      console.log('[preferiti] caricati dal localStorage:', teams.length);
      return new FavoriteTeams(teams);
    } catch (error) {
      console.warn('[preferiti] salvataggio illeggibile, si parte senza preferiti:', readErrorMessage(error));
      return new FavoriteTeams();
    }
  }

  // Lettura: list è una copia, così da fuori la collezione non si cambia
  get list(): Team[] { return [...this.#teams.values()]; }
  get size(): number { return this.#teams.size; }
  has(id: string): boolean { return this.#teams.has(id); }
  get(id: string): Team | undefined { return this.#teams.get(id); }

  // Aggiungi e togli: true se la collezione cambia; una squadra già presente non si duplica
  add(team: Team): boolean {
    if (this.#teams.has(team.id)) return false;
    this.#teams.set(team.id, team);
    this.#save('aggiunta', team);
    return true;
  }

  remove(id: string): boolean {
    const team = this.#teams.get(id);
    if (!team) return false;
    this.#teams.delete(id);
    this.#save('tolta', team);
    return true;
  }

  // Salvataggio dopo ogni modifica; senza spazio o permesso i preferiti valgono solo per questa visita
  #save(change: string, team: Team): void {
    console.log(`[preferiti] ${change}:`, team.name, '→', this.#teams.size, 'in tutto');
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.list));
    } catch (error) {
      console.warn('[preferiti] localStorage non scrivibile, valgono solo per questa visita:', readErrorMessage(error));
    }
  }
}
