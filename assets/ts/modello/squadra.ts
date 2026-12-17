// Squadra (Modello, OOP): campi privati in sola lettura; nasce da fromApi, che controlla i dati al bordo,
// e con toJSON torna nella forma dell'API, che dal localStorage ripassa da fromApi
import { readId, readText, readHttpsUrl } from './campi.js';

// Squadra come arriva dall'API: ogni campo può mancare o valere null, quindi lo controlla fromApi
export interface RawTeam {
  idTeam?: string | null;
  strTeam?: string | null;
  strBadge?: string | null;
  strLeague?: string | null;
  strCountry?: string | null;
  strSport?: string | null;
}

// Squadra già controllata: tutti i campi ci sono, solo lo stemma può mancare
interface TeamFields {
  id: string;
  name: string;
  badge: string | null;
  league: string;
  country: string;
  sport: string;
}

export class Team {
  #id: string;
  #name: string;
  #badge: string | null;
  #league: string;
  #country: string;
  #sport: string;

  // Riceve un oggetto con i nomi dei campi (sono più di tre); lo chiama solo fromApi
  constructor({ id, name, badge, league, country, sport }: TeamFields) {
    this.#id = id;
    this.#name = name;
    this.#badge = badge;
    this.#league = league;
    this.#country = country;
    this.#sport = sport;
  }

  // Dalla risposta dell'API (idTeam, strTeam…): Team, oppure null se mancano id o nome
  static fromApi(raw: RawTeam | null): Team | null {
    const id = readId(raw?.idTeam);
    const name = readText(raw?.strTeam);
    if (!raw || !id || !name) {
      console.warn('[modello] squadra scartata, mancano id o nome:', raw?.idTeam, raw?.strTeam);
      return null;
    }
    return new Team({
      id,
      name,
      badge: readHttpsUrl(raw.strBadge),
      league: readText(raw.strLeague),
      country: readText(raw.strCountry),
      sport: readText(raw.strSport),
    });
  }

  // Per il localStorage: JSON.stringify non vede i campi privati, e senza toJSON darebbe {}
  toJSON(): RawTeam {
    return {
      idTeam: this.#id,
      strTeam: this.#name,
      strBadge: this.#badge,
      strLeague: this.#league,
      strCountry: this.#country,
      strSport: this.#sport,
    };
  }

  // Getter in sola lettura; badge è l'URL originale (o null): le misure le sceglie la vista
  get id(): string { return this.#id; }
  get name(): string { return this.#name; }
  get badge(): string | null { return this.#badge; }
  get league(): string { return this.#league; }
  get country(): string { return this.#country; }
  get sport(): string { return this.#sport; }
}
