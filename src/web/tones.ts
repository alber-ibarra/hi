import { createContext } from "preact";

/** Un color por cuenta: se reconoce de un vistazo en cuál se está. */
const TONES = ["#979aef", "#fcb979", "#4cc393", "#8ccbf2", "#f3a6c0", "#e6d068"];

export const tonesFor = (accounts: { id: string }[]): Record<string, string> =>
  Object.fromEntries(accounts.map((account, index) => [account.id, TONES[index % TONES.length]!]));

export const Tones = createContext<Record<string, string>>({});
