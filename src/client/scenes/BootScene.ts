import Phaser from 'phaser';
import { RNG } from '../../shared/rng';
import { createMonster } from '../../shared/damage';
import { SPECIES_IDS } from '../../shared/data';
import { loadGame, clearSave } from '../../shared/save';
import { START_MONEY } from '../../shared/shop';
import { DEFAULT_ZONE, getZone } from '../../shared/zones';
import { rollZoneWilds, partyAvgLevel } from '../../shared/zonegen';
import type { Monster, PlayerState } from '../../shared/types';

export class BootScene extends Phaser.Scene {
  constructor() { super('Boot'); }

  preload() {
    // 20 只怪的官方立绘，已下载到 public/sprites
    for (const id of SPECIES_IDS) {
      this.load.image(`sp-${id}`, `./sprites/${id}.png`);
    }
  }

  create() {
    // ?reset=1 只生效一次：清掉参数，否则玩家之后按 F5 会反复清档
    const url = new URL(window.location.href);
    if (url.searchParams.get('reset') === '1') {
      clearSave();
      url.searchParams.delete('reset');
      window.history.replaceState(null, '', url.toString());
    }
    const rng = new RNG(Date.now() >>> 0);
    const saved = loadGame();
    const player: PlayerState = saved ?? {
      party: [
        createMonster('pikachu', 5, rng, 'player-0'),
        createMonster('bulbasaur', 5, rng, 'player-1'),
      ],
      box: [],
      items: {
        poke: 10, great: 3, ultra: 1,
        potion: 5, superPotion: 2, hyperPotion: 0,
        antidote: 2, paralyzeHeal: 2, awakening: 1, burnHeal: 1, fullHeal: 1, ether: 2,
      },
      activeIndex: 0,
      pokedex: {
        pikachu: { seen: true, caught: true, count: 1 },
        bulbasaur: { seen: true, caught: true, count: 1 },
      },
      badges: 0,
      wins: 0,
      money: START_MONEY,
      zone: DEFAULT_ZONE,
      posX: 480,
      posY: 285,
    };

    // 野生怪按「当前所在地图」生成：等级基准取队伍平均值，种类按区域权重抽
    const wilds: Monster[] = rollZoneWilds(getZone(player.zone), partyAvgLevel(player.party), rng);

    this.scene.start('World', { player, wilds, rngSeed: rng.seed, loaded: !!saved });
  }
}
