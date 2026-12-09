// Bonus planning (one bonus roughly every 3 pages) and the prompt engineers give to their own Claude Code.

import type { Book, Page } from "./types";

export const BONUS_EVERY = 3;

/** Planned slots: every 3rd page, starting at the first page with exercises. */
export function bonusSlots(book: Book): number[] {
  const first = book.pages.findIndex((p) => p.exercises.length > 0);
  if (first < 0) return [];
  const out: number[] = [];
  for (let i = first; i < book.pages.length; i += BONUS_EVERY) out.push(i);
  return out;
}

/** A slot counts as done when a bonus sits on it or on a neighbouring page. */
export const slotDone = (book: Book, slot: number) => book.bonuses.some((b) => Math.abs(b.page - slot) <= 1);

export interface Idea { type: string; why: string }

const RULES: [RegExp, Idea][] = [
  [/přiřaď|spoj|správn[ýé] dvojic|k sobě/i, { type: "Přiřazování dvojic", why: "na straně se přiřazuje nebo spojuje" }],
  [/doplň|chybějící|vynechan/i, { type: "Doplňovačka", why: "na straně se doplňují pojmy do textu" }],
  [/seřaď|pořad|postupně|od nejmenšího|od největšího/i, { type: "Řazení", why: "na straně se řadí podle pořadí" }],
  [/pravd|nepravd|ano.{0,3}ne|platí/i, { type: "Pravda / nepravda", why: "na straně se rozhoduje, co platí" }],
  [/mapa|map[ěu]|vyznač|zakresli|obrázek|popiš/i, { type: "Popisky do obrázku", why: "na straně je obrázek nebo mapa s popisky" }],
  [/přesmyčk|tajenk|osmisměrk|křížovk/i, { type: "Slovní hra", why: "na straně je přesmyčka nebo tajenka" }],
];

export function suggestIdeas(page: Page): Idea[] {
  const text = [page.title, page.text, ...page.exercises.map((e) => e.text)].join(" ");
  const out = RULES.filter(([re]) => re.test(text)).map(([, idea]) => idea);
  out.push({ type: "Kvíz s výběrem odpovědi", why: "hodí se na každé téma" });
  return out.slice(0, 4);
}

export function bonusPrompt(book: Book, page: Page, idea: string, note: string): string {
  const chapter = book.chapters[page.chapter]?.name ?? "";
  const solutions = page.solutions.filter((s) => !s.ignored && s.kind === "text").map((s) => s.text).filter(Boolean);
  return `# Bonus pro interaktivní učebnici Taktik

Vytvoř jeden interaktivní bonus k učebnici. Výsledkem je **jediný soubor \`bonus.html\`**, který inženýr nahraje do editoru.

## Kontext

- Učebnice: ${book.title}
- Kapitola: ${chapter}
- Strana: ${page.name}${page.title ? ` – ${page.title}` : ""}
- Typ bonusu: ${idea || "vyber nejvhodnější"}
${note ? `- Poznámka inženýra: ${note}\n` : ""}
## Obsah strany (text ze sazby)

${page.text || "(strana nemá text)"}

${solutions.length ? `## Správné odpovědi ze strany\n\n${solutions.slice(0, 120).map((s) => `- ${s}`).join("\n")}\n` : ""}
## Požadavky

1. Jeden soubor HTML, všechno uvnitř (CSS i JavaScript). Žádné externí knihovny, písma, obrázky ani síťové požadavky. Obrázky jen jako inline SVG.
2. Česky, pro žáky 2. stupně ZŠ. Krátké a jasné zadání nahoře.
3. Ověř si fakta podle obsahu strany. Nevymýšlej nová tvrzení, která na straně nejsou.
4. Ovládání myší, prstem i klávesnicí (Tab, Enter, mezerník). Viditelné zaměření prvků.
5. Okamžitá zpětná vazba (správně / zkus znovu) a tlačítko „Zkusit znovu“ na konci.
6. Rozložení se přizpůsobí oknu 360–1200 px šířky, bez vodorovného posouvání.
7. Styl Taktik: písmo Verdana (nadpisy tučně), oranžová #FF661A pro akce, tyrkysová #00A5A0 pro správně, bílé pozadí, zaoblené rohy.
8. Žádné ukládání dat, cookies, sledování ani odkazy ven. Bonus běží v izolovaném rámu bez přístupu k síti.
9. Velikost souboru do 300 kB.

Na začátek souboru dej komentář \`<!-- bonus: <krátký název> -->\`. Odevzdej jen hotový soubor.
`;
}

export function bonusTitleFromHtml(html: string): string | null {
  return /<!--\s*bonus:\s*([^>]{1,80}?)\s*-->/i.exec(html)?.[1] ?? /<title>([^<]{1,80})<\/title>/i.exec(html)?.[1]?.trim() ?? null;
}
