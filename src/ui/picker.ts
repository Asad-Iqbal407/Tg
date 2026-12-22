import { CATEGORIES, CATEGORY_LABEL, CATEGORY_OF, recentGames } from '../games/categories';
import { GAMES } from '../games/registry';
import type { GameId } from '../games/types';
import type { App } from './app';
import { h } from './dom';
import { icon } from './icons';

const RECENT = 5;

/** The game played last, or the first game in the arcade for a player who has not played yet. */
export function lastPlayedGame(app: App): GameId {
  const ids = GAMES.map((g) => g.id);
  return recentGames(app.arcade.profile.games, ids, 1)[0] ?? ids[0] ?? 'runner';
}

/**
 * A menu for choosing one game out of the whole arcade: the ones played lately first, then every game by category.
 * `extra` adds choices that are not games ("All games"), above the rest.
 */
export function gamePicker<T extends string = never>(
  app: App,
  o: {
    label: string;
    value: GameId | T;
    extra?: readonly (readonly [T, string])[];
    onChange: (value: GameId | T) => void;
  },
): HTMLElement {
  const option = (id: string, text: string) => h('option', { text, attrs: { value: id } });
  const select = h('select', { class: 'select picker__select', attrs: { 'aria-label': o.label } });
  for (const [id, text] of o.extra ?? []) select.appendChild(option(id, text));
  const recent = recentGames(
    app.arcade.profile.games,
    GAMES.map((g) => g.id),
    RECENT,
  );
  const groups: [string, GameId[]][] = [
    ['Played lately', recent],
    ...CATEGORIES.map((c): [string, GameId[]] => [
      CATEGORY_LABEL[c],
      GAMES.filter((g) => CATEGORY_OF[g.id] === c && !recent.includes(g.id)).map((g) => g.id),
    ]),
  ];
  for (const [label, ids] of groups) {
    if (ids.length === 0) continue;
    const group = h('optgroup', { attrs: { label } });
    for (const id of ids) group.appendChild(option(id, GAMES.find((g) => g.id === id)?.title ?? id));
    select.appendChild(group);
  }
  select.value = o.value;
  select.addEventListener('change', () => {
    app.sfx('click');
    o.onChange(select.value as GameId | T);
  });
  return h(
    'label',
    { class: 'picker' },
    h('span', { class: 'picker__label', text: o.label }),
    h('span', { class: 'picker__box' }, select, icon('chevron', 'icon picker__arrow')),
  );
}
