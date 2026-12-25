/* EARTH ONLINE paper-doll catalog. Every sprite uses the same 96×144 canvas. */
(() => {
  const items = [];
  const add = (id, name, category, layer, file, unlock = 'always', group = '') => items.push({ id, name, category, layer, src: `assets/pixel/${file}.png`, unlock, group });
  [
    ['hair-waves','栗棕微卷','hair','waves'],['hair-bob','杏色短波波','hair','bob'],['hair-ponytail','高束马尾','hair','ponytail'],['hair-long','墨色长直发','hair','long'],['hair-braid','莓果编发','hair','braid','city']
  ].forEach(([id,name,category,file,unlock]) => add(id,name,category,'hairBack',`${file}-back`,unlock||'always',file));
  [
    ['top-rose','玫瑰针织衫','tops','top-rose'],['top-sage','鼠尾草衬衫','tops','top-sage'],['top-cream','奶油方领上衣','tops','top-cream'],['top-stripe','海风条纹衫','tops','top-stripe'],['top-work','小鱼职业衬衫','tops','top-work','career']
  ].forEach(x=>add(x[0],x[1],x[2],'top',x[3],x[4]||'always'));
  [
    ['bottom-skirt','暖棕百褶裙','bottoms','bottom-skirt'],['bottom-jeans','晴日直筒裤','bottoms','bottom-jeans'],['bottom-olive','橄榄工装裤','bottoms','bottom-olive'],['bottom-floral','花园长裙','bottoms','bottom-floral'],['bottom-formal','香槟西裤','bottoms','bottom-formal','wealth']
  ].forEach(x=>add(x[0],x[1],x[2],'bottom',x[3],x[4]||'always'));
  [['coat-caramel','焦糖风衣','coat-caramel','always'],['coat-traveler','旅人蓝外套','coat-traveler','travel'],['coat-gala','十万庆典披肩','coat-gala','wealth']].forEach(x=>add(x[0],x[1],'coats','coat',x[2],x[3]));
  [['shoes-oxford','栗子牛津鞋','shoes'],['shoes-sneaker','森林运动鞋','shoes','health'],['shoes-rose','玫粉玛丽珍','shoes'],['shoes-boot','秋日短靴','shoes'],['shoes-loafer','奶油乐福鞋','shoes']].forEach(x=>add(x[0],x[1],'shoes','shoes',x[0],x[3]||'always'));
  [['dress-garden','花园午后连衣裙','dresses','dress-garden'],['dress-celebration','十万庆典礼服','dresses','dress-celebration','wealth']].forEach(x=>add(x[0],x[1],x[2],'dress',x[3],x[4]||'always'));
  [['bag-canvas','帆布通勤包','bags','bag-canvas'],['bag-travel','旅行邮差包','bags','bag-travel','travel'],['bag-mini','莓果小挎包','bags','bag-mini']].forEach(x=>add(x[0],x[1],x[2],'bag',x[3],x[4]||'always'));
  [['acc-star','金色星星耳饰','accessories','acc-star'],['acc-bow','莓粉发夹','accessories','acc-bow'],['acc-glasses','琥珀圆眼镜','accessories','acc-glasses'],['acc-scarf','鼠尾草围巾','accessories','acc-scarf'],['acc-necklace','小珍珠项链','accessories','acc-necklace'],['acc-headphones','雾蓝耳机','accessories','acc-headphones'],['acc-flower','雏菊发饰','accessories','acc-flower','travel'],['acc-watch','暖金腕表','accessories','acc-watch','career'],['acc-pin','旅行徽章','accessories','acc-pin','travel'],['acc-crown','星光发冠','accessories','acc-crown','rich']].forEach(x=>add(x[0],x[1],x[2],'accessory',x[3],x[4]||'always'));
  [['inner-lilac','薰衣草内搭','inner','inner-lilac']].forEach(x=>add(x[0],x[1],'innerwear','inner',x[3]));
  [['item-coffee','窗边咖啡','hand-coffee','always'],['item-book','随身手账','hand-book','always'],['item-flower','纪念小花','hand-flower','travel']].forEach(x=>add(x[0],x[1],'special','handheld',x[2],x[3]));
  const scenes = [
    {id:'bedroom',name:'私人卧室',icon:'⌂',file:'scene-bedroom',place:'休息与日常'},
    {id:'wardrobe',name:'像素衣帽间',icon:'◇',file:'scene-wardrobe',place:'试穿与搭配'},
    {id:'office',name:'温暖办公室',icon:'▤',file:'scene-office',place:'工作与技能'},
    {id:'street',name:'鼠尾草街道',icon:'⌖',file:'scene-street',place:'城市漫步'},
    {id:'cafe',name:'街角咖啡厅',icon:'▣',file:'scene-cafe',place:'朋友与灵感'},
    {id:'park',name:'午后公园',icon:'♧',file:'scene-park',place:'健康与松弛'}
  ];
  const isUnlocked = (item, facts = {}) => {
    if (!item || item.unlock === 'always') return true;
    if (item.unlock === 'wealth') return Number(facts.savings || 0) >= 100000;
    if (item.unlock === 'travel') return Number(facts.trips || 0) >= 1;
    if (item.unlock === 'career') return Number(facts.careerRecords || 0) >= 5;
    if (item.unlock === 'health') return Number(facts.healthRecords || 0) >= 5;
    return !!facts.achievements?.includes(item.unlock);
  };
  window.EarthWardrobe = { items, scenes, categories:[['hair','发型'],['tops','上衣'],['bottoms','裙装 / 裤装'],['dresses','连衣裙'],['coats','外套'],['shoes','鞋子'],['bags','包包'],['accessories','饰品'],['special','手持物']], defaults:{hair:'hair-waves',inner:'inner-lilac',top:'top-rose',bottom:'bottom-skirt',dress:null,coat:null,shoes:'shoes-oxford',bag:null,accessories:[],handheld:null}, isUnlocked };
})();
