/**
 * 關卡腳本的文字（SPEC §22）：次要任務名稱、物件名稱和台詞，依腳本裡的代號查詢。
 * 腳本只放代號，文字放在這裡。全部是【暫定】，正式世界觀定了再改。
 */
export const SCRIPT_TEXT = {
  quests: {
    cellar: '救出地窖裡的村民',
    sunKnight: '讓首席騎士查看教堂的祭壇',
  } as Readonly<Record<string, string>>,
  objects: {
    farmGate: '農莊大門',
    farmBack: '農莊後門',
    winch: '門閂的絞盤',
    cellar: '地窖蓋',
    supplies: '箱子',
    altar: '祭壇',
  } as Readonly<Record<string, string>>,
  lines: {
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
