import type { BoostId, GameDefinition } from '../games/types';
import { BOOSTS, getSkin, skinsFor, toSkinData } from '../meta/catalog';
import { CHALLENGE_COINS, CHALLENGE_XP } from '../meta/challenge';
import { MEDAL_NAME, MEDAL_REWARD, medalCount, MEDALS, MEDAL_SCORES } from '../meta/medals';
import { reachedStage } from '../meta/stages';
import type { App } from './app';
import { compact, duration, fmt, h, isTouchDevice } from './dom';
import { icon } from './icons';
import { Modal } from './overlay';
import { drawGamePreview, drawSkinPreview, schedulePreview } from './previews';

/** Pre-game screen: how to play, best scores, loadout (skin) and boost selection. */
export function openLobby(app: App, def: GameDefinition): void {
  const modal = new Modal(app.overlayHost, { title: def.title, className: 'modal--lobby' });
  const selected = new Set<BoostId>();
  const profile = () => app.arcade.profile;

  const art = h('canvas', { class: 'lobby__art', attrs: { width: 640, height: 300, 'aria-hidden': 'true' } });
  const renderArt = () => {
    const skin = getSkin(profile().equipped[def.id]);
    // The lobby's pill sits along the bottom edge, so whole-board art stays centred here.
    if (skin) schedulePreview(() => drawGamePreview(def, toSkinData(skin), art, 0));
  };
  renderArt();

  const rec = profile().games[def.id];

  const controls = h(
    'dl',
    { class: 'controls-list' },
    ...def.controls.flatMap(([k, v]) => [h('dt', null, h('kbd', { text: k })), h('dd', { text: v })]),
  );

  const skinRow = h('div', { class: 'skin-row', attrs: { role: 'radiogroup', 'aria-label': 'Choose skin' } });
  const renderSkins = () => {
    skinRow.replaceChildren();
    for (const s of skinsFor(def.id)) {
      const owned = profile().owned.includes(s.id);
      const equipped = profile().equipped[def.id] === s.id;
      const c = h('canvas', {
        class: 'skin-chip__art',
        attrs: { width: 96, height: 96, 'aria-hidden': 'true' },
      });
      drawSkinPreview(s, c);
      const btn = h(
        'button',
        {
          class: `skin-chip rarity--${s.rarity} ${equipped ? 'is-selected' : ''} ${owned ? '' : 'is-locked'}`,
          attrs: {
            type: 'button',
            role: 'radio',
            'aria-checked': equipped ? 'true' : 'false',
            'aria-label': `${s.name}${owned ? '' : ' (locked)'}`,
            title: owned ? s.name : `${s.name} — unlock in the shop`,
          },
          on: {
            click: () => {
              if (!owned) {
                modal.close();
                app.navigate('shop');
                return;
              }
              app.arcade.equip(s.id);
              app.sfx('select');
              renderSkins();
              renderArt();
            },
          },
        },
        c,
        owned ? null : h('span', { class: 'skin-chip__lock' }, icon('lock')),
      );
      skinRow.appendChild(btn);
    }
  };
  renderSkins();

  const boostList = h('div', { class: 'boost-list' });
  const renderBoosts = () => {
    boostList.replaceChildren();
    for (const b of BOOSTS) {
      const have = profile().consumables[b.id] ?? 0;
      const on = selected.has(b.id);
      const effect = def.boostEffects[b.id] ?? b.description;
      const btn = h(
        'button',
        {
          class: `boost-toggle ${on ? 'is-on' : ''}`,
          attrs: { type: 'button', 'aria-pressed': on ? 'true' : 'false', disabled: have <= 0 },
          on: {
            click: () => {
              if (selected.has(b.id)) selected.delete(b.id);
              else selected.add(b.id);
              app.sfx('click');
              renderBoosts();
            },
          },
        },
        h('span', { class: 'boost-toggle__dot' }),
        h(
          'span',
          { class: 'boost-toggle__text' },
          h('strong', { text: b.name }),
          h('small', { text: effect }),
        ),
        h('span', { class: 'boost-toggle__count', text: `×${have}` }),
      );
      btn.style.setProperty('--boost', b.color);
      boostList.appendChild(btn);
    }
  };
  renderBoosts();

  // Which stage to begin at: any the player has stood on.
  let stage = 1;
  const stageName = def.stageName;
  const reached = reachedStage(profile(), def);
  const stageRow = h('div', {
    class: 'stage-row',
    attrs: { role: 'radiogroup', 'aria-label': `Choose where to start` },
  });
  const stageNote = h('p', { class: 'muted small' });
  const renderStages = () => {
    if (!stageName) return;
    const chips: HTMLElement[] = [];
    for (let n = 1; n <= reached; n++) {
      chips.push(
        h('button', {
          class: `stage-chip ${n === stage ? 'is-on' : ''}`,
          text: String(n),
          attrs: {
            type: 'button',
            role: 'radio',
            'aria-checked': n === stage ? 'true' : 'false',
            'aria-label': `${stageName} ${n}`,
          },
          on: {
            click: () => {
              stage = n;
              app.sfx('click');
              const at = stageRow.scrollLeft;
              renderStages();
              stageRow.scrollLeft = at;
              stageRow.querySelector<HTMLElement>('.is-on')?.focus({ preventScroll: true });
            },
          },
        }),
      );
    }
    if (reached < (def.stageMax ?? Infinity))
      chips.push(
        h(
          'span',
          {
            class: 'stage-chip is-locked',
            attrs: { title: `Reach ${stageName} ${reached + 1} to unlock it` },
          },
          icon('lock'),
        ),
      );
    stageRow.replaceChildren(...chips);
    stageNote.textContent =
      reached === 1
        ? `Reach ${stageName} 2 and you can start from it next time.`
        : stage === 1
          ? 'From the start: high scores and medals count.'
          : `From ${stageName} ${stage}: earns coins and XP. High scores and medals only count from the start.`;
    playLabel.textContent = stage === 1 ? 'Play' : `Play from ${stageName} ${stage}`;
  };
  const playLabel = h('span', { text: 'Play' });

  const play = h(
    'button',
    {
      class: 'btn btn--primary btn--xl',
      attrs: { type: 'button' },
      on: {
        click: () => {
          app.sfx('select');
          modal.close();
          app.launch(def.id, [...selected], { stage });
        },
      },
    },
    icon('play'),
    playLabel,
  );
  renderStages();

  const held = medalCount(def.id, rec.best);
  const medals = h(
    'ol',
    { class: 'medal-row' },
    ...MEDALS.map((m, i) =>
      h(
        'li',
        {
          class: `medal-goal medal--${m} ${i < held ? 'is-won' : ''}`,
          attrs: {
            title: `${MEDAL_NAME[m]}: ${fmt(MEDAL_SCORES[def.id][i] ?? 0)} points, +${MEDAL_REWARD[m].coins} coins${MEDAL_REWARD[m].gems ? ` and +${MEDAL_REWARD[m].gems} gems` : ''}`,
          },
        },
        icon('medal'),
        h('span', { class: 'medal-goal__score', text: compact(MEDAL_SCORES[def.id][i] ?? 0) }),
        h('span', { class: 'medal-goal__name', text: i < held ? `${MEDAL_NAME[m]} ✓` : MEDAL_NAME[m] }),
      ),
    ),
  );

  const versus = def.versus;
  const together =
    versus &&
    h(
      'section',
      { class: 'lobby__section challenge challenge--versus' },
      h(
        'div',
        { class: 'challenge__text' },
        h('h3', null, icon('users'), 'Two players'),
        h('p', { class: 'muted small', text: isTouchDevice() ? versus.touch : versus.keys }),
        h('p', {
          class: 'muted small',
          text: `Player 1: ${versus.players[0]}. Player 2: ${versus.players[1]}.`,
        }),
      ),
      h(
        'button',
        {
          class: 'btn btn--ghost',
          attrs: { type: 'button' },
          on: {
            click: () => {
              app.sfx('select');
              modal.close();
              app.launch(def.id, [], { versus: true });
            },
          },
        },
        'Play a friend',
      ),
    );

  const ch = app.arcade.challengeStatus(def.id);
  const daily = h(
    'section',
    { class: 'lobby__section challenge' },
    h(
      'div',
      { class: 'challenge__text' },
      h('h3', null, icon('star'), 'Daily Challenge'),
      h('p', {
        class: 'muted small',
        text: ch.bonusAvailable
          ? `Everyone gets the same run today. Score on it for +${CHALLENGE_COINS} coins and +${CHALLENGE_XP} XP.`
          : `Bonus claimed. Today's best: ${fmt(ch.best)} over ${ch.plays} ${ch.plays === 1 ? 'try' : 'tries'}. Beat it!`,
      }),
    ),
    h(
      'button',
      {
        class: 'btn btn--ghost',
        attrs: { type: 'button' },
        on: {
          click: () => {
            app.sfx('select');
            modal.close();
            app.launch(def.id, [...selected], { challenge: true });
          },
        },
      },
      'Play today’s run',
    ),
  );

  modal.el.style.setProperty('--accent', def.accent);
  modal.body.append(
    h(
      'div',
      { class: 'lobby' },
      h(
        'div',
        { class: 'lobby__hero' },
        art,
        h('span', { class: 'pill', text: `Inspired by ${def.inspiredBy}` }),
      ),
      h('p', { class: 'lobby__desc', text: def.description }),
      h(
        'div',
        { class: 'lobby__stats' },
        stat('Best', fmt(rec.best)),
        stat('Plays', fmt(rec.plays)),
        stat('Time played', duration(rec.totalTime)),
      ),
      stageName
        ? h('section', { class: 'lobby__section' }, h('h3', { text: 'Start at' }), stageRow, stageNote)
        : null,
      h('section', { class: 'lobby__section' }, h('h3', { text: 'Medals' }), medals),
      together ?? null,
      h(
        'section',
        { class: 'lobby__section' },
        h('h3', { text: 'Controls' }),
        controls,
        h('p', { class: 'muted small', text: `Touch: ${def.touchHint}` }),
      ),
      daily,
      h('section', { class: 'lobby__section' }, h('h3', { text: 'Loadout' }), skinRow),
      h(
        'section',
        { class: 'lobby__section' },
        h('h3', { text: 'Boosts for this run' }),
        boostList,
        h('p', {
          class: 'muted small',
          text: 'Selected boosts are used up when the run starts. Buy more in the shop.',
        }),
      ),
      h('div', { class: 'modal__actions modal__actions--sticky' }, play),
    ),
  );
  showLatest(stageRow);
}

/** Scrolls the newest stages into view, once the row has been laid out. */
function showLatest(row: HTMLElement): void {
  requestAnimationFrame(() => {
    row.scrollLeft = row.scrollWidth;
  });
}

function stat(label: string, value: string): HTMLElement {
  return h(
    'div',
    { class: 'stat' },
    h('span', { class: 'stat__value', text: value }),
    h('span', { class: 'stat__label', text: label }),
  );
}
