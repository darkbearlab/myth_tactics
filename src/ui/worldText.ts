import type { ChainId, Difficulty, QuestId, StoryId, WorldNodeId } from '../roster/data/worldMap';
import type { Rumor } from '../roster/worldMap';

/**
 * 世界地圖原型的文字（SPEC §23）。全部是【暫定】。
 * 傳聞故意說得模糊（設計師在 2026-12-07 決定），不顯示精確的倒數。
 */
export const WORLD_TEXT = {
  title: '世界地圖（原型）',
  menuNote: '在霧裡趕路：救誰、先救誰、錯過了會怎樣',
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
    riverTown: '河港鎮',
    hillTown: '山城',
    harbor: '漁港',
    mineTown: '礦坑鎮',
    northTown: '北岸鎮',
    oldWood: '霧心',
  } satisfies Record<WorldNodeId, string>,
  day: (day: number, last: number): string => `第 ${day} 天／共 ${last} 天`,
  renown: (n: number): string => `聲望 ${n}`,
  gold: (n: number): string => `金幣 ${n}`,
  here: '你在這裡',
  noNews: '沒有聽到什麼消息。',
  fogHeart: '霧最濃的地方，走不進去。',
  heard: (daysAgo: number): string => (daysAgo === 0 ? '剛聽說：' : `${daysAgo} 天前聽說：`),
  go: (days: number): string => `前往（${days} 天）`,
  fogRoad: '這條路還在霧裡，要多走一天，也比較容易遇到怪物。',
  clearRoad: '這條路最近走過，霧還沒蓋回來。',
  needRenown: (n: number): string => `這條路被沿路的人堵住了，要花 ${n} 點聲望說服他們放行。打通後一直開著。`,
  openRoad: (n: number): string => `打通這條路（${n} 聲望）`,
  difficulty: { easy: '容易', normal: '普通', hard: '困難' } satisfies Record<Difficulty, string>,
  reward: (gold: number, renown: number): string => [gold > 0 ? `金幣 +${gold}` : '', renown > 0 ? `聲望 +${renown}` : ''].filter(Boolean).join('、'),
  /** 城鎮（SPEC §23.7） */
  town: {
    fallen: '城裡被怪物佔了。守軍擋不住霧裡湧出來的怪物，帶著居民退到郊外，搭起了難民營。',
    retaken: '城鎮已經收復，酒館又開了門。',
    retake: (d: string): string => `收復（${d}）`,
    enter: '進城',
    campTitle: (name: string): string => `${name}郊外的難民營`,
    campBody: ['帳篷擠在城牆外的泥地上。守軍隊長說，只要有人能把怪物趕出去，他們就回城裡。'],
    retakeWon: (name: string): string => `${name}收復了。居民陸續回到城裡，酒館又開了門。`,
    tavernTitle: '酒館：特殊兵種（金幣）',
    special: (kind: string, gold: number, left: number): string => `${kind}　${gold} 金幣（整場戰役還剩 ${left} 個）`,
    hire: '雇用',
    noSpecial: '這裡沒有特殊兵種。',
    companionsTitle: '隨行人員（聲望）',
    companion: (name: string, renown: number): string => `${name}　${renown} 聲望`,
    invite: '邀請同行',
    joined: '已經同行',
    noCompanion: '這裡沒有可以同行的人。',
    intelTitle: '情報',
    intelBody: (gold: number): string => `花 ${gold} 金幣，打聽兩步以內的消息。`,
    buyIntel: '打聽',
    noIntel: '打聽了一圈，附近沒有什麼消息。',
    roadTitle: '整修道路（聲望）',
    roadLine: (place: string, days: number): string => `往${place}的路（現在 ${days} 天）`,
    improve: (renown: number, days: number): string => `少走 ${days} 天（${renown} 聲望）`,
    roadDone: '已經修到最短',
    capNote: '特殊兵種整場戰役有上限：買一個少一個，陣亡了也不會補回來。',
  },
  /** 平民的故事（佔位） */
  stories: {
    wagon: { title: '被困的車隊', body: ['一隊載著難民的車陷在泥裡，怪物在林邊打轉。'], won: '車隊跟著我們走了一段，才往南去。' },
    well: { title: '井邊的孩子', body: ['幾個孩子躲在井裡，井口趴著一隻怪物。'], won: '孩子們被送回了最近的難民營。' },
    chapel: { title: '小教堂', body: ['路邊的小教堂門窗都釘死了，裡面有人在唱歌，外面圍了一大群怪物。'], won: '教堂裡的人出來時，誰也沒說話。' },
    deserters: { title: '逃兵', body: ['一群丟了旗子的士兵被怪物堵在橋頭。他們看見首席騎士，低下了頭。'], won: '逃兵們說要回去找自己的隊長。' },
    grave: { title: '路邊的墳', body: ['路邊躺著一家人，沒有人埋。'], won: '埋好了。路過的人記住了這件事。' },
  } satisfies Record<StoryId, { title: string; body: string[]; won: string }>,
  storyNote: (d: string): string => `難度：${d}`,
  help: '幫忙',
  ignore: '不管他們',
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
  /** 騎士的系列任務（SPEC §23.8）：每一步的文字；won 帶下一步的地點 */
  quests: {
    youthHunt: {
      lost: '這裡只剩一支斷掉的標槍。林中騎士沒有再出現。',
      ending: { joined: '林中騎士和我們一起打倒了巨獸，跟上了隊伍。', lost: '林中騎士一個人去追巨獸，沒有回來。', open: '林中騎士還在等我們。', never: '沒有人遇見林中的那個年輕人。' },
      steps: [
        {
          title: '林邊的野獸',
          rumor: (p: string): string => `${p}附近有個年輕人在追什麼東西，好幾天沒闔眼。`,
          body: ['一群野獸圍著一個沒穿盔甲的年輕人。他背著標槍，一邊退一邊笑。'],
          won: (next: string): string => `野獸散了。他卻抱怨：「你們這麼多人，把我追了三天的獵物嚇跑了。」他說會在${next}等，要幫忙的話，少帶點人。`,
        },
        {
          title: '追蹤',
          body: ['林中騎士蹲在泥地上看腳印。「人多了，牠就不出來。」'],
          won: (next: string): string => `腳印越來越大，被咬斷的樹有一人粗。林中騎士說那不是野獸，是巨獸。他先去${next}守著，叫我們把人帶齊。`,
        },
        {
          title: '巨獸',
          body: ['地在震。林中騎士站在倒下的樹上，朝那東西擲出第一支標槍。'],
          won: (): string => '巨獸倒下了。林中騎士拔回標槍，說這是他第一次不是一個人打獵。林中騎士正式加入了預備隊。',
        },
      ],
    },
    sunGraves: {
      lost: '有人在路邊找到一個穿太陽罩袍的騎士，身上的傷沒有包紮。沒有人知道該把他埋在哪一座墳。',
      ending: { joined: '日盛騎士帶著沒好的傷，跟上了隊伍。', lost: '日盛騎士一個人倒在路邊，又多了一座墳。', open: '日盛騎士還在找自己是誰。', never: '墳地的鬧鬼傳聞，沒有人去查。' },
      steps: [
        {
          title: '鬧鬼的墳地',
          // 這一步他還是敵人裡的一個，不說「暫時同行」
          stranger: true,
          rumor: (p: string): string => `酒館裡有人說，${p}的墳地鬧鬼：好幾座墳刻著同一個名字，夜裡全都空了。`,
          body: [
            '墳地裡每一座墳都刻著同一個名字。土是從裡面推開的。',
            '霧裡走出一個穿太陽罩袍的騎士，接著是第二個、第三個，從四面八方圍過來。每一個都是同一張臉，有的已經爛到只剩下骨頭。',
          ],
          won: (): string =>
            '最後一個倒下後，又吐了一口血站起來。他是活的。每砍倒一具屍體，他就像自己被砍了一刀，痛得清醒過來。「這劍法……我認得。」他擦掉嘴邊的血，說他需要一點時間，然後往霧裡走了。之後也許能在城鎮的酒館打聽到他的消息。',
        },
        {
          title: '農民的巢穴',
          rumor: (p: string): string => `酒館裡有人說，${p}附近有個騎士替農民趕走了怪物，不收錢，也不說名字。`,
          body: ['日盛騎士坐在田埂上磨劍。「很多事我還是想不起來。可是這件事，我不用記得也知道該怎麼做。」', '他指著山坡上的洞口，問你要不要陪他把那個巢穴清掉。'],
          won: (): string => '巢穴燒起來的時候，他看著首席騎士看了很久。「我想起你是誰了。」他沒有說下去，只請你再給他一點時間。',
        },
        {
          title: '倒在路邊的騎士',
          body: ['路邊的溝裡躺著一個人，太陽罩袍被血浸透了。怪物圍著他，他還握著劍。', '是日盛騎士。他看見你們，笑了一下：「果然一個人是不行的。」'],
          won: (): string => '他被扶起來時說，下一次換他走在前面。日盛騎士正式加入了預備隊。',
        },
      ],
    },
  } satisfies Record<QuestId, { lost: string; ending: Record<'joined' | 'lost' | 'open' | 'never', string>; steps: { title: string; body: string[]; rumor?: (p: string) => string; stranger?: boolean; won: (next: string) => string }[] }>,
  /** 系列任務共用的文字 */
  quest: {
    soon: (knight: string): string => `${knight}約在這裡會合，還要幾天。`,
    here: (knight: string): string => `${knight}在這裡等我們。`,
    leaving: (knight: string): string => `${knight}快等不下去了。`,
    moved: '（原本約好的地方錯過了，改在這裡。）',
    find: (knight: string): string => `去找${knight}`,
    wait: (days: number): string => `在這裡等（${days} 天）`,
    with: (knight: string): string => `${knight}暫時和我們同行；這一步打完他還會走，全部完成才正式加入。`,
    limit: (bands?: number, people?: number): string =>
      `這一戰只能帶 ${[bands !== undefined ? `${bands} 組` : '', people !== undefined ? `${people} 個人` : ''].filter(Boolean).join('、')}去。（原型：戰鬥直接結算，只有上場的人算參戰。）`,
    step: (n: number, total: number): string => `第 ${n}／${total} 步`,
    wounded: (knight: string, hp: number): string => `${knight}帶著重傷上場（生命剩 ${Math.round(hp * 100)}%），他倒下就失敗。（原型：戰鬥直接結算，先只顯示文字。）`,
    tavernTitle: '酒館的傳聞',
    noTavernNews: '最近沒有新的傳聞。',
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
    tally: (towns: number, total: number, helped: number): string => `收復了 ${towns}／${total} 座城鎮，幫了 ${helped} 次路上的人。`,
    body: (last: number): string => `第 ${last} 天過去了。這一輪的原型到這裡結束。`,
    manor: { won: '老騎士和村民逃了出來。', lateWon: '老騎士死在莊園裡。', lateSeen: '老騎士死在莊園裡。', none: '沒有人去過老騎士的莊園。' },
    ferry: { won: '暴烈騎士跟上了隊伍。', lateWon: '渡口只留下一把劍。', lateSeen: '渡口只留下一把劍。', none: '沒有人去過渡口。' },
    butcher: { won: '屠夫騎士跟上了隊伍。', lateWon: '屠夫騎士跟上了隊伍。', lateSeen: '屠夫騎士跟上了隊伍。', none: '沒有人找到屠宰場的瘋子。' },
  },
};
