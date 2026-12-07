/**
 * 關卡腳本的文字（SPEC §22）：次要任務名稱、物件名稱和台詞，依腳本裡的代號查詢。
 * 腳本只放代號，文字放在這裡。全部是【暫定】，正式世界觀定了再改。
 */
export const SCRIPT_TEXT = {
  quests: {
    cellar: '救出地窖裡的村民',
    sunKnight: '讓首席騎士查看教堂的祭壇',
    relic: '找回旅人的遺物',
  } as Readonly<Record<string, string>>,
  /** 對話中說話的人的名稱，依腳本名稱；沒有時用單位的名稱 */
  speakers: {} as Readonly<Record<string, string>>,
  /** 腳本目標（ObjectiveDef 的 script）的名稱 */
  objectives: {
    findLady: '解除三塊符石，找到湖邊的人',
  } as Readonly<Record<string, string>>,
  objects: {
    farmGate: '農莊大門',
    farmBack: '農莊後門',
    winch: '門閂的絞盤',
    cellar: '地窖蓋',
    supplies: '箱子',
    altar: '祭壇',
    // 林中迷路
    veil: '怎麼也走不進去的樹林',
    stoneWest: '西邊的符石',
    stoneEast: '東邊的符石',
    stoneNorth: '北邊的符石',
    springOnce: '快要乾涸的泉水',
    springSlow: '林中的泉水',
    relic: '旅人的包袱',
  } as Readonly<Record<string, string>>,
  lines: {
    // 林中迷路（SPEC §22.13）
    'wood.lost.1': '離開王都的第三天，林子裡的路開始不對勁。',
    'wood.lost.2': '這棵倒下的樹，我們剛才經過兩次了。',
    'wood.lost.3': '不只是樹。太陽一直停在同一個地方，鳥也不叫了。',
    'wood.lost.4': '有人不想讓我們過去。',
    'wood.lost.5': '老法師的霧不會只是霧。林子裡一定有撐住這道障眼法的東西——找到它，打碎它。',
    'wood.lost.6': '林子深處傳來低沉的嚎叫。',
    'wood.prowl': '林子裡有東西朝這裡來了。',
    'wood.stone1': '符石上的刻紋暗了下去，四周的霧淡了一點。還有別的符石。',
    'wood.stone2': '又一塊符石暗了。北邊那片樹林的輪廓在晃動，只剩最後一塊。',
    'wood.springOnce': '泉水湧了一下就乾了。附近的人覺得傷口不再那麼痛。',
    'wood.springSlow': '冰涼的泉水讓附近的人恢復了精神。水位降了，要過一陣子才會滿。',
    'wood.relic': '一個旅人的包袱：幾枚銀幣，和一封沒寄出的信。',
    'wood.veil.1': '最後一塊符石碎裂的同時，北邊那片怎麼也走不進去的樹林，像霧一樣散開了。',
    'wood.veil.2': '原來路一直在那裡。',
    'wood.veil.3': '樹林後面傳來水聲。',
    'wood.lake.1': '湖面平得像一塊黑色的玻璃。霧在這裡停住了，像是不敢靠近。',
    'wood.lake.2': '你們打碎了三塊符石。很久沒有人走得到這裡了。',
    'wood.lake.3': '我們在找王后。王都已經陷落了。',
    'wood.lake.4': '我知道。她經過這座湖，霧替她擋住了追兵——也把你們擋在外面。',
    'wood.lake.5': '那你為什麼要幫我們？',
    'wood.lake.6': '因為霧不會永遠站在你們這邊。我跟你們走一段。',
    'wood.lake.7': '湖的化身加入了隊伍。',
    'sample.intro': '農莊的大門從裡面閂上了。院子西邊的牆外應該有轉動門閂的絞盤。',
    'sample.winch': '絞盤轉動，門閂拉開，大門慢慢打開了。',
    'sample.yard': '院子裡很安靜。地窖蓋下面傳來敲打聲：有人被關在下面。',
    'sample.cellar': '三個村民從地窖爬出來，拿起草叉，願意跟著首席騎士走。',
    'sample.supplies': '箱子裡只剩一些乾糧和繃帶。',
    'sample.chapelKnight': '首席騎士：「這座教堂……我們以前在這裡守過夜。」',
    'sample.chapelArcher': '弓手：「牆上都是箭孔，這裡打過仗。」',
    'sample.chapelMilitia': '村民：「神父還在的時候，每個月都會來這裡。」',
    'sample.sunJoins': '首席騎士在祭壇前跪下。一名騎士從廢墟的陰影裡走出來：日盛的騎士加入了。',
    'sample.altarOther': '祭壇上積滿灰塵，看不出什麼。也許要首席騎士親自來。',
    'sample.raid': '東北邊傳來吼聲，一群怪物朝這裡來了！可以躲進農莊，把門關上。',
    'sample.doorBroken': '門被打破了！',
    'sample.raidersBeaten': '來襲的怪物都倒下了。往北邊的出口走。',
  } as Readonly<Record<string, string>>,
} as const;
