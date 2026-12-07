import type { ChainId, WorldNodeId } from '../roster/data/worldMap';
import type { Rumor } from '../roster/worldMap';

/**
 * 世界地圖原型的文字（SPEC §23）。全部是【暫定】。
 * 傳聞故意說得模糊（設計師在 2026-12-07 決定），不顯示精確的倒數。
 */
export const WORLD_TEXT = {
  title: '世界地圖（原型）',
  menuNote: '18 天內在霧裡趕路：救誰、先救誰、錯過了會怎樣',
  menuContinue: (day: number): string => `繼續世界地圖（原型，第 ${day} 天）`,
  menuRestart: '重新開始世界地圖',
  restartConfirm: '要重新開始嗎？這一輪的地圖和隊伍都會清除。',
  restartYes: '清除並重新開始',
  intro: [
    '王都已經在身後了。霧從西邊的老林裡漫出來，蓋住了每一條路。',
    '我們聽說，附近還有人在撐著。來不來得及，要看我們先往哪裡走。',
  ],
  nodes: {
    capital: '王都',
    village: '燒毀的村子',
    landing: '登陸的海灣',
    convent: '修道院',
    cross: '十字路口',
    southFord: '南渡口',
    northFord: '北渡口',
    eastManor: '東莊園',
    westManor: '西莊園',
    market: '市集小鎮',
    tollTown: '關口小鎮',
    woods: '北方的林子',
    lake: '湖',
    oldWood: '霧心',
  } satisfies Record<WorldNodeId, string>,
  day: (day: number, last: number): string => `第 ${day} 天／共 ${last} 天`,
  renown: (n: number): string => `聲望 ${n}`,
  here: '你在這裡',
  noNews: '沒有聽到什麼消息。',
  fogHeart: '霧最濃的地方，走不進去。',
  heard: (daysAgo: number): string => (daysAgo === 0 ? '剛聽說：' : `${daysAgo} 天前聽說：`),
  go: (days: number): string => `前往（${days} 天）`,
  fogRoad: '這條路還在霧裡，要多走一天，也比較容易遇到怪物。',
  clearRoad: '這條路最近走過，霧還沒蓋回來。',
  needRenown: (n: number): string => `要有 ${n} 點聲望，這條路上的人才肯放行。`,
  notAdjacent: '從這裡沒有路直接過去。',
  prep: '整備',
  quit: '回到選單',
  rumors: {
    manor: {
      early: (p: string): string => `有人說，${p}的老爺把村民都關進了莊園，像在等什麼人。`,
      urgent: (p: string): string => `逃出來的人說，${p}撐不了幾天了。`,
      late: (p: string): string => `${p}那邊，已經看不到煙了。`,
      done: (p: string): string => `${p}的事已經結束了。`,
    },
    ferry: {
      early: (p: string): string => `${p}有個騎士一個人守著，不讓怪物過河。`,
      urgent: (p: string): string => `撐船的人說，${p}那個騎士快站不住了。`,
      late: (p: string): string => `${p}已經沒有人守了。`,
      done: (p: string): string => `${p}的事已經結束了。`,
    },
    butcher: {
      early: (p: string): string => `${p}有個瘋子，把怪物一隻隻掛起來。`,
      urgent: (p: string): string => `聽說${p}的那個瘋子要走了。`,
      late: (p: string): string => `${p}的瘋子已經不在了。`,
      done: (p: string): string => `${p}的事已經結束了。`,
    },
  } satisfies Record<ChainId, Record<Rumor['news'], (place: string) => string>>,
  /** 走進地點時的事件 */
  events: {
    manor: {
      title: '莊園',
      body: [
        '莊園的門用推車堵著，裡面擠滿了村民。一個白鬍子的老人站在牆頭，手裡的斧子還在滴血。',
        '他看見首席騎士，愣了一下。怪物正從林子那邊壓過來。',
      ],
      won: '老騎士讓村民上了船。他問首席騎士有沒有見過他兒子。老騎士和三名民兵加入了預備隊。',
    },
    ruins: {
      title: '莊園的廢墟',
      body: ['莊園只剩一圈焦黑的牆。院子裡的屍體還沒涼透，怪物還在裡面翻找。'],
      won: '在倒塌的門樓下找到了老騎士。他的斧子斷成兩截。',
    },
    ferry: {
      title: '渡口',
      body: ['渡口的木台上站著一個人，腳邊堆滿了屍體。他頭也不回地罵：「再晚一點，我就自己過河去了。」'],
      won: '暴烈騎士加入了預備隊。他看了首席騎士一眼，沒說謝。',
    },
    ferryLate: {
      title: '渡口',
      body: ['渡口的木台塌了一半。台上插著一把劍，劍柄上的皮已經被血泡爛。沒有人。'],
    },
    butcher: {
      title: '屠宰場',
      body: {
        plain: ['鎮上每一根梁上都掛著東西。一個人在肉鋪裡哼歌，一邊剁，一邊和怪物說話。'],
        withFather: ['鎮上每一根梁上都掛著東西。一個人在肉鋪裡哼歌，一邊剁，一邊和怪物說話。', '老騎士停下腳步。他認得那首歌。'],
        fatherDead: ['鎮上每一根梁上都掛著東西。一個人在肉鋪裡哼歌，一邊剁，一邊和怪物說話。', '歌是以前莊園裡唱的那一首。'],
      },
      won: {
        plain: '屠夫騎士擦了擦刀，說他只是個屠夫。然後跟了上來。屠夫騎士加入了預備隊。',
        withFather: '他看見老騎士，刀停在半空。只有那一下，他像是清醒的。屠夫騎士加入了預備隊。',
        fatherDead: '有人告訴他莊園的事。他笑了很久，然後說：「那我就沒有家可以回了。」屠夫騎士加入了預備隊。',
      },
    },
    encounter: {
      title: '路上',
      body: ['霧裡有東西擋住了去路。'],
      won: '清出了一條路。',
    },
  },
  fight: '迎戰',
  /** 原型先不接實際戰鬥（設計師在 2026-12-07 決定） */
  autoResolved: '（原型：戰鬥直接結算為勝利，沒有傷亡。）',
  leave: '先離開',
  ok: '繼續',
  defeatEvent: '隊伍退了出來。事情還沒有結束，可以再來。',
  defeatRoad: (place: string): string => `隊伍退回了${place}。花掉的天數不會回來。`,
  renownGain: (n: number): string => `聲望 +${n}`,
  ending: {
    title: '霧沒有散',
    body: (last: number): string => `第 ${last} 天過去了。這一輪的原型到這裡結束。`,
    manor: { won: '老騎士和村民逃了出來。', lateWon: '老騎士死在莊園裡。', lateSeen: '老騎士死在莊園裡。', none: '沒有人去過老騎士的莊園。' },
    ferry: { won: '暴烈騎士跟上了隊伍。', lateWon: '渡口只留下一把劍。', lateSeen: '渡口只留下一把劍。', none: '沒有人去過渡口。' },
    butcher: { won: '屠夫騎士跟上了隊伍。', lateWon: '屠夫騎士跟上了隊伍。', lateSeen: '屠夫騎士跟上了隊伍。', none: '沒有人找到屠宰場的瘋子。' },
  },
};
