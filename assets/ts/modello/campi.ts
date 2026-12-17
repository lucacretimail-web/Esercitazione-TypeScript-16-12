// Campi — lettura dei dati che arrivano da fuori (API e localStorage), parte del Modello.
// Si controlla una volta sola, qui al bordo: dentro l'app i dati sono già validi.
// Funzioni pure e senza log: il log lo scrivono le factory quando scartano un dato.
// I parametri sono unknown, non any: TypeScript obbliga a controllare il valore prima di usarlo

// Id: solo cifre, perché finisce negli URL dell'API e negli attributi data-*; altrimenti null
export function readId(value: unknown): string | null {
  const id = String(value ?? '').trim();
  return /^\d+$/.test(id) ? id : null;
}

// Testo: la stringa senza spazi in testa e in coda; tutto il resto diventa ''
export const readText = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

// URL: solo indirizzi https validi, perché finiscono in src e srcset; altrimenti null
export function readHttpsUrl(value: unknown): string | null {
  const url = typeof value === 'string' ? URL.parse(value.trim()) : null;
  return url?.protocol === 'https:' ? url.href : null;
}

// Messaggio di un errore: in un catch il valore è unknown, perché in JavaScript si può lanciare qualunque cosa
export const readErrorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));
