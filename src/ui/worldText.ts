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
    ferry: {
      early: (p: string): string => `${p}擠滿了等船過河的村民，怪物在對岸的林子裡打轉。`,
      urgent: (p: string): string => `撐船的人說，${p}的村民撐不了幾天了。`,
      late: (p: string): string => `${p}已經沒有人了。`,
      done: (p: string): string => `${p}的事已經結束了。`,
    },
  } satisfies Record<ChainId, Record<Rumor['news'], (place: string) => string>>,
  /** 走進地點時的事件 */
  events: {
    ferry: {
      title: '渡口',
      body: ['渡口的木台上擠滿了村民，船只有一艘，一次只能載幾個人。怪物從林子裡湧出來了。'],
      won: '最後一船村民過了河。撐船的人說，他會記得是誰守住了渡口。',
    },
    ferryLate: {
      title: '渡口',
      body: ['渡口的木台塌了一半，船翻在岸邊。地上散著包袱和鞋子。沒有人。'],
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
    kayEctor: {
      lost: '城裡的人說，肉鋪的廚子和一個拄著劍的老人一起出了城，往霧裡走了。',
      ending: {
        joined: '屠夫騎士和老騎士一起跟上了隊伍。',
        lost: '父子倆一直沒有再見到面。',
        open: '肉鋪的廚子還在等一個人回來。',
        never: '沒有人注意到城裡肉鋪的那個廚子。',
      },
      steps: [
        {
          title: '肉鋪的廚子',
          rumor: (p: string): string => `酒館裡有人說，${p}的酒館來了個新廚子，燉的肉好吃得不像這個年頭會有的東西。`,
          body: [
            '酒館後頭的灶上燉著一大鍋肉。掌杓的男人背對著門，聽見腳步聲，手停了一下。',
            '「這個腳步聲，我聽了好多年。」他沒有回頭。「你還是走得那麼急。」',
            '你們聊起從前的事：城堡的廚房、總是吵架的晚宴、那些早就不在的人。他笑著說，他已經不想再打仗了。',
            '臨走前，他只盛了一碗肉湯給首席騎士。「我能給的，就只有這個。」',
          ],
          won: (): string => '湯還是熱的。他說要是路上遇見一個拄著劍走路的老頭，替他看一眼就好。',
        },
        {
          title: '拄著劍的老人',
          stranger: true,
          body: [
            '路上走來一群農民，前頭是一個老人，把劍當拐杖拄著走。他剛替他們趕走了一群怪物，正要帶他們去已經收復的城鎮。',
            '他聽見首席騎士的腳步聲，抬起頭：「是你啊。王呢？怎麼到處都是霧？」',
            '他什麼都不知道。林子裡的怪物又追上來了。',
            '目標：讓老騎士和至少一名民兵走到首席騎士這邊的撤離區。',
          ],
          won: (place: string): string => `農民們都到了。老騎士說他要帶他們去${place}，那裡聽說有個廚子，燉的肉很好吃。`,
        },
        {
          title: '一鍋肉湯',
          body: [
            '老騎士走進酒館，廚子手裡的杓子掉進了鍋裡。',
            '兩個人很久都沒有說話。後來老騎士坐下來，喝了一碗湯，說了一聲：「跟你娘燉的一樣。」',
            '那天晚上，霧裡的怪物摸到了城牆下。',
          ],
          won: (): string => '天亮時，父子倆並肩站在城門口。廚子把圍裙掛回灶邊。屠夫騎士、老騎士和兩名民兵正式加入了預備隊。',
        },
      ],
    },
    brothers: {
      lost: '城裡的人說，那對兄弟後來各走各的，再也沒有一起出現過。',
      ending: {
        joined: '潔身騎士和暴烈騎士兩兄弟一起跟上了隊伍。',
        lost: '兩兄弟始終沒有和好。',
        open: '兩兄弟還沒有把話說開。',
        never: '沒有人理會酒館裡那個喝醉鬧事的騎士。',
      },
      steps: [
        {
          title: '喝醉的騎士',
          rumor: (p: string): string => `酒館裡有人說，${p}來了個喝醉的騎士，天天打架，說要去把怪物殺光。`,
          body: [
            '酒館裡翻倒了兩張桌子。一個穿板甲的騎士坐在地上，手裡還抓著酒壺。是暴烈騎士。',
            '他看見首席騎士，笑了一下：「你也來看我笑話？」',
            '他說王倒下那天，他在別處喝酒。他哥哥到現在都不肯跟他說話。「我要去把外面的怪物殺光。殺夠了，他總會看我一眼。」',
          ],
          won: (next: string): string => `他把酒壺砸在地上，說明天就去${next}。誰攔他，他就連那個人一起打。`,
        },
        {
          title: '被圍住的弟弟',
          body: [
            '暴烈騎士被怪物圍在中間，渾身是血，還在往前砍。',
            '另一頭，一個穿白罩袍、拿著盾的騎士帶著幾個村民衝了過來。是他哥哥，潔身騎士。',
          ],
          won: (next: string): string => `怪物散了。潔身騎士看著弟弟，只說了一句：「你又喝了。」弟弟沒回嘴。兩人都說要回${next}，但沒有一起走。`,
        },
        {
          title: '兄弟',
          body: [
            '兩兄弟在酒館裡碰上了。弟弟先開口：「你就不能罵我一次嗎！那天我不在，你罵我啊！」',
            '哥哥沉默了很久，然後真的罵了。罵得很兇，罵到最後兩個人都哭了。',
            '那天晚上，怪物摸到了城門口。',
          ],
          won: (): string => '天亮時，兩兄弟背靠背站在城門口，誰也沒再提那天的事。潔身騎士和暴烈騎士正式加入了預備隊。',
        },
      ],
    },
    tristan: {
      lost: '有人說看見一個弓手一個人往霧裡走，說要去殺一個國王。之後再也沒有消息。',
      ending: {
        joined: '獵人騎士報了仇，和白帆之槍一起跟上了隊伍。',
        lost: '獵人騎士一個人去找馬克國王，死在他手上。傳說又重演了一次。',
        open: '獵人騎士還在找殺他的人。',
        never: '沒有人理會那個見人就殺的弓手。',
      },
      steps: [
        {
          title: '見人就殺的獵人',
          stranger: true,
          rumor: (p: string): string => `${p}附近有個弓手見人就射，村民和怪物都殺。`,
          body: [
            '林邊躺著村民，也躺著怪物，身上都插著同樣的箭。',
            '一個披著鎖子頭巾的弓手站在屍體中間，眼神是空的。他看見你們，又搭上了一支箭。',
          ],
          won: (): string => '他中了一劍，往林子裡逃了。首席騎士認得那把弓：「……崔斯坦？」',
        },
        {
          title: '清醒的獵人',
          body: [
            '路邊有人在等你們。是那個弓手，這次眼睛是清醒的。',
            '「我記得你，老朋友。」他說他是被一個人吵醒的。那個人踏進了這片霧，就是當年從背後刺死他的馬克國王。',
            '「他就在附近，我感覺得到。陪我去找他。」',
          ],
          won: (next: string): string => `他說馬克國王的人馬在${next}。他會先去那裡等，不會等太久。`,
        },
        {
          title: '馬克國王',
          body: [
            '馬克國王帶著他的人馬站在霧裡。他身後有一面破掉的白帆，帆上綁著一個看不清楚的影子。',
            '獵人騎士拉開弓：「這次換我先出手。」',
          ],
          won: (): string =>
            '馬克國王倒下時，那面白帆燒了起來。帆上的影子落到地上，變成一個拿著長矛的女人。她看著獵人騎士，說不出話。獵人騎士和白帆之槍正式加入了隊伍。',
        },
      ],
    },
    maimed: {
      lost: '湖邊再也沒有人繞著走了。',
      ending: {
        joined: '斷手騎士跟上了隊伍，不再每天去湖邊。',
        lost: '斷手騎士一個人去找霧的源頭，沒有回來。',
        open: '斷手騎士還在找霧散不掉的原因。',
        never: '沒有人注意到湖邊那個只有一隻手的騎士。',
      },
      steps: [
        {
          title: '湖邊的騎士',
          rumor: (p: string): string => `${p}附近有個只有一隻手的騎士，每天繞著湖走，碰到怪物就打。`,
          body: ['湖邊的蘆葦裡，一個只有一隻手的騎士被怪物圍住了。他用剩下的那隻手揮劍，一步也不退。'],
          won: (): string =>
            '怪物散了。他喘著氣，沒認出首席騎士，只抱怨這霧濃得什麼都看不見。問他為什麼在這裡，他不說，眼睛一直看著湖面。他知道王已經走了，可是每天還是會來湖邊繞一圈。',
        },
        {
          title: '黑斗篷的女人',
          body: [
            '路邊站著一個穿黑斗篷、戴銀頭冠的女人，像是早就在等你們。是摩根。',
            '「別緊張，我不是來打架的。」她說。「你們在湖邊碰到他了吧？那個傻子每天都去，好像王會從湖裡走回來。」',
            '「這霧不是天災，是梅林弄的。他把每個地方都關在霧裡，誰也找不到誰。」',
            '首席騎士問她為什麼要告訴自己。她笑了：「我跟亞瑟作對了一輩子。總得有人讓他清醒，罵名我來背就好。」',
          ],
          won: (): string => '她說完就走進霧裡，只留下一句：「那個傻子也在找霧的原因。去告訴他吧。」',
        },
        {
          title: '霧從哪裡來',
          rumor: (p: string): string => `${p}附近有個只有一隻手的騎士到處問人，這霧是從哪裡來的。`,
          body: [
            '只有一隻手的騎士坐在路邊的石頭上，膝上攤著一張畫滿記號的舊地圖。他問遍了附近的人，沒有人知道霧是從哪裡來的。',
            '首席騎士把摩根的話告訴他：霧是梅林弄的。',
            '他愣了很久，這次終於認出了她。「……是你。」他沒有多問，只說他要想一想。',
          ],
          won: (next: string): string => `他把地圖收起來，說他會往${next}那邊走。`,
        },
        {
          title: '王守過的地方',
          body: ['路上傳來打鬥聲。斷手騎士又被怪物圍住了，這次他身後護著幾個村民。'],
          won: (): string => '「王走了。」他把劍收回鞘裡。「可是王拚了命守住的地方，我不能看著它變成這樣。」斷手騎士正式加入了預備隊。',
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
    final: (knights: string): string => `${knights}和我們一起作戰；打完這一場就正式加入預備隊。`,
    limit: (bands?: number, people?: number): string =>
      `這一戰只能帶 ${[bands !== undefined ? `${bands} 組` : '', people !== undefined ? `${people} 個人` : ''].filter(Boolean).join('、')}去。（原型：戰鬥直接結算，只有上場的人算參戰。）`,
    step: (n: number, total: number): string => `第 ${n}／${total} 步`,
    wounded: (knight: string, hp: number): string => `${knight}帶著重傷上場（生命剩 ${Math.round(hp * 100)}%），他倒下就失敗。（原型：戰鬥直接結算，先只顯示文字。）`,
    noBattle: '（這一步沒有戰鬥。）',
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
    ferry: { won: '渡口的村民都過了河。', lateWon: '渡口沒有人等到船。', lateSeen: '渡口沒有人等到船。', none: '沒有人去過渡口。' },
  },
};
