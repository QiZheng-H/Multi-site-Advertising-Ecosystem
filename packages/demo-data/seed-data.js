/**
 * Four-site demo knowledge base (v2).
 *
 * All delivery statistics (impressions, clicks, spend) are intentionally NOT
 * seeded here. They must be produced by real API calls. Product views are also
 * not seeded: the demo starts from a clean interest profile.
 */

export const TOPICS = [
  { id: 'finance', label: '财经商业', description: '看懂钱、公司与市场如何运转', sortOrder: 1 },
  { id: 'tech', label: '科技数码', description: '理解正在改变生活的技术与产品', sortOrder: 2 },
  { id: 'travel', label: '旅行摄影', description: '用脚步和镜头重新认识世界', sortOrder: 3 },
  { id: 'culture', label: '人文艺术', description: '在文字、艺术与历史里安顿自己', sortOrder: 4 },
  { id: 'sports', label: '运动户外', description: '训练身体，也走向更远的山野', sortOrder: 5 },
  { id: 'food', label: '生活美食', description: '从一日三餐里发现生活的分寸', sortOrder: 6 },
];

export const MEMBERS = [
  {
    id: 'taobaobao',
    name: '淘宝宝',
    fullName: '淘宝宝 · 电商',
    kind: 'ecommerce',
    tagline: '把喜欢的商品，带进生活',
    description: '淘宝宝是电商会员站：消费者浏览商品、商家管理商品并提交商品广告。',
    accentColor: '#e05b2a',
  },
  {
    id: 'bilili',
    name: 'bilili',
    fullName: 'bilili · 视频',
    kind: 'media',
    tagline: '刷到有趣，也看见所需',
    description: 'bilili 是视频媒体站：推荐流与播放页展示经过审核的商品广告。',
    accentColor: '#19a89b',
  },
  {
    id: 'weibobo',
    name: '微博博',
    fullName: '微博博 · 图文',
    kind: 'media',
    tagline: '此刻发生，值得一刷',
    description: '微博博是图文信息流媒体站：首页与正文详情页展示经过审核的商品广告。',
    accentColor: '#c8432f',
  },
];

export const SLOTS = [
  {
    id: 'bilili_feed',
    memberId: 'bilili',
    name: 'bilili 推荐流 · 信息流广告',
    pageType: 'video_feed',
    placement: 'feed_after_third',
    spec: '16:9 图文卡片',
    width: 960,
    height: 540,
  },
  {
    id: 'bilili_video',
    memberId: 'bilili',
    name: 'bilili 视频播放页 · 播放器下方',
    pageType: 'video_detail',
    placement: 'player_below',
    spec: '16:9 横向卡片',
    width: 960,
    height: 540,
  },
  {
    id: 'weibobo_feed',
    memberId: 'weibobo',
    name: '微博博 首页信息流 · 第三条后',
    pageType: 'post_feed',
    placement: 'feed_after_third',
    spec: '16:9 图文卡片',
    width: 960,
    height: 540,
  },
  {
    id: 'weibobo_post',
    memberId: 'weibobo',
    name: '微博博 正文详情页 · 正文底部',
    pageType: 'post_detail',
    placement: 'post_footer',
    spec: '16:9 横向卡片',
    width: 960,
    height: 540,
  },
];

export const PRODUCTS = [
  {
    productId: 'tb_p_001',
    name: '随身记账本 Pro',
    category: '财务工具',
    topicId: 'finance',
    description: '把每天的收支记清楚：一本可随身携带的记账本，附月度现金流表与年度预算页。',
    priceCents: 6800,
    imagePath: '/media/products/tb_p_001.svg',
  },
  {
    productId: 'tb_p_002',
    name: '小公司现金流手册',
    category: '商业管理',
    topicId: 'finance',
    description: '写给创业者和小店主的现金流实操手册：三张表、一份安全垫清单、十二个淡季案例。',
    priceCents: 8900,
    imagePath: '/media/products/tb_p_002.svg',
  },
  {
    productId: 'tb_p_003',
    name: '云岚降噪耳机',
    category: '数码配件',
    topicId: 'tech',
    description: '通勤路上，安静一点。云岚主动降噪耳机，四十小时续航，轻至 210 克。',
    priceCents: 39900,
    imagePath: '/media/products/tb_p_003.svg',
  },
  {
    productId: 'tb_p_004',
    name: '轻羽机械键盘',
    category: '电脑外设',
    topicId: 'tech',
    description: '轻羽 84 键机械键盘，三模连接，热插拔轴座，给桌面留更多空间。',
    priceCents: 29900,
    imagePath: '/media/products/tb_p_004.svg',
  },
  {
    productId: 'tb_p_005',
    name: '行旅轻量登机箱',
    category: '旅行装备',
    topicId: 'travel',
    description: '20 寸登机尺寸，2.6 公斤，静音万向轮与可扩展拉链仓，适合两到三天的短途旅行。',
    priceCents: 45900,
    imagePath: '/media/products/tb_p_005.svg',
  },
  {
    productId: 'tb_p_006',
    name: '山野微单相机套装',
    category: '摄影器材',
    topicId: 'travel',
    description: '2400 万像素微单相机，含 16-50mm 镜头与两块电池，轻装记录每一段旅途。',
    priceCents: 69900,
    imagePath: '/media/products/tb_p_006.svg',
  },
  {
    productId: 'tb_p_007',
    name: '纸间手账礼盒',
    category: '文创文具',
    topicId: 'culture',
    description: '一本布面手账、六色墨水与三枚印章，把读过的书和走过的路留在纸上。',
    priceCents: 12900,
    imagePath: '/media/products/tb_p_007.svg',
  },
  {
    productId: 'tb_p_008',
    name: '博物馆联名帆布袋',
    category: '艺术周边',
    topicId: 'culture',
    description: '十二盎司厚帆布，馆藏纹样印花，内置小口袋，通勤与逛展都刚好。',
    priceCents: 9900,
    imagePath: '/media/products/tb_p_008.svg',
  },
  {
    productId: 'tb_p_009',
    name: '云跑缓震跑鞋',
    category: '运动鞋服',
    topicId: 'sports',
    description: '回弹中底与透气针织鞋面，为日常五公里和第一次半马准备。',
    priceCents: 49900,
    imagePath: '/media/products/tb_p_009.svg',
  },
  {
    productId: 'tb_p_010',
    name: '轻量徒步背包',
    category: '户外装备',
    topicId: 'sports',
    description: '28 升轻量徒步背包，背负透气，含防雨罩与登山杖挂点。',
    priceCents: 35900,
    imagePath: '/media/products/tb_p_010.svg',
  },
  {
    productId: 'tb_p_011',
    name: '手冲咖啡壶套装',
    category: '厨房器具',
    topicId: 'food',
    description: '细口手冲壶、陶瓷滤杯与 40 张滤纸，在家也能冲出一杯干净明亮的咖啡。',
    priceCents: 27900,
    imagePath: '/media/products/tb_p_011.svg',
  },
  {
    productId: 'tb_p_012',
    name: '一人食不粘锅',
    category: '厨房器具',
    topicId: 'food',
    description: '20 厘米不粘小锅，导热快、好清洗，做一顿十分钟的工作日晚餐刚刚好。',
    priceCents: 15900,
    imagePath: '/media/products/tb_p_012.svg',
  },
];

/** 12 bilili videos (2 per topic) and 12 weibobo posts (2 per topic). */
export const MEDIA_CONTENT = [
  {
    id: 'bili_finance_1', memberId: 'bilili', type: 'video', topicId: 'finance', category: '财经',
    title: '三分钟看懂降息如何影响你的房贷', subtitle: '十分钟经济学',
    summary: '利率变化如何沿着房贷、存款和消费计划，走进每个家庭的月度预算。',
    author: '林知远', durationSeconds: 184, publishedDaysAgo: 0,
    body: '降息不是只出现在新闻标题里。它会先改变银行的资金成本，再沿着房贷重定价日、存款利率和消费计划，慢慢传到每个家庭。\n\n这一期我们用一张家庭现金流表，把政策利率、贷款利率和你的实际月供放在一起讲清楚。',
  },
  {
    id: 'bili_finance_2', memberId: 'bilili', type: 'video', topicId: 'finance', category: '商业',
    title: '小店的现金流为什么比利润重要', subtitle: '小店会客厅',
    summary: '一家社区面包店如何靠三张表，熬过每年最难的两个月。',
    author: '程一舟', durationSeconds: 245, publishedDaysAgo: 1,
    body: '利润是观点，现金才是事实。订单很多、账上却只剩一个月工资，是不少小店的真实处境。\n\n这期视频走进一家社区面包店，看看主理人怎样用收支表、报废表和发薪日历，把淡季稳稳过完。',
  },
  {
    id: 'bili_tech_1', memberId: 'bilili', type: 'video', topicId: 'tech', category: '数码',
    title: '云岚降噪耳机深度体验：通勤路上的安静', subtitle: '硬件茶水间',
    summary: '一周通勤实测：降噪、续航和佩戴感，究竟哪一项最影响日常体验？',
    author: '阿澄', durationSeconds: 312, publishedDaysAgo: 0,
    body: '我们带着云岚降噪耳机坐了两条地铁、走了一小时路，也开了一场三十分钟的线上会议。\n\n视频会从降噪深度、四十小时续航和 210 克重量三个角度，给出真实通勤场景下的体验结论。',
  },
  {
    id: 'bili_tech_2', memberId: 'bilili', type: 'video', topicId: 'tech', category: '数码',
    title: 'AI 编程工具到底改变了什么', subtitle: '科技慢谈',
    summary: '从补全代码到重构项目：AI 助手真正省下的时间在哪里？',
    author: '闻溪', durationSeconds: 276, publishedDaysAgo: 2,
    body: 'AI 编程工具很擅长生成样板代码，也会在复杂项目里一本正经地给出错误答案。\n\n这期视频不讨论它会否取代程序员，而是实测三类任务：补全、重构和写测试，看看时间到底省在哪里、风险又在哪里。',
  },
  {
    id: 'bili_travel_1', memberId: 'bilili', type: 'video', topicId: 'travel', category: '旅行',
    title: '周末逃离城市：两小时慢车旅行', subtitle: '城市漫游指南',
    summary: '一张慢车票、一座叫不出名字的小城，和一份不赶时间的周末计划。',
    author: '阿岸', durationSeconds: 228, publishedDaysAgo: 1,
    body: '周五下班后坐上一班慢车，两个小时后抵达一座小城。先找菜市场，再找住处。\n\n视频记录了两天一夜的行程：早上的粉店、午后的旧书店、傍晚的河堤，以及一只 20 寸登机箱能装下什么。',
  },
  {
    id: 'bili_travel_2', memberId: 'bilili', type: 'video', topicId: 'travel', category: '旅行',
    title: '用一台相机记录一座城的清晨', subtitle: '取景框外',
    summary: '等光、找层次、留一点空：清晨街头摄影的三个小练习。',
    author: '阿岸', durationSeconds: 197, publishedDaysAgo: 3,
    body: '旅行照片最容易失败的瞬间，是正午的强光。真正让人记住一座城市的，往往是清晨六点街角油条的蒸汽。\n\n这期视频带你走一段晨间街拍路线，用一台轻便微单练习等光、找层次和留白。',
  },
  {
    id: 'bili_culture_1', memberId: 'bilili', type: 'video', topicId: 'culture', category: '文化',
    title: '博物馆里，为什么值得慢下来', subtitle: '看展手记',
    summary: '在一幅画前停留三分钟和三十秒，看到的几乎是两个不同的东西。',
    author: '闻溪', durationSeconds: 262, publishedDaysAgo: 1,
    body: '看展正在成为一项需要高效完成的任务：两小时，十二个展厅，再赶晚饭前的电影。\n\n这里不教艺术史，只提供三个慢看的方法：选一件作品、围着它走一圈，再在旁边的长椅上坐一会儿。',
  },
  {
    id: 'bili_culture_2', memberId: 'bilili', type: 'video', topicId: 'culture', category: '文化',
    title: '重读一本旧书是什么体验', subtitle: '书页之间',
    summary: '同一本书在不同年纪重读，会读出不同的句子，也会遇见当时的自己。',
    author: '林知远', durationSeconds: 214, publishedDaysAgo: 4,
    body: '整理书架时翻出一本大学时买的旧书，扉页上还有一句当年写给自己的话。\n\n这期视频聊重读：二十岁划线的地方，现在为什么不再心动；当年匆匆掠过的一页，又为什么让人停下来很久。',
  },
  {
    id: 'bili_sports_1', memberId: 'bilili', type: 'video', topicId: 'sports', category: '运动',
    title: '第一次半程马拉松的配速策略', subtitle: '跑步教室',
    summary: '从五公里到 21.0975 公里：赛前四周怎么练、比赛当天怎么分配体力。',
    author: '程一舟', durationSeconds: 268, publishedDaysAgo: 2,
    body: '第一次跑半马，最常见的错误是前五公里跑太快。\n\n这期视频给出一份四周备赛表和三种配速策略，也聊聊跑鞋、补给与赛后恢复。',
  },
  {
    id: 'bili_sports_2', memberId: 'bilili', type: 'video', topicId: 'sports', category: '户外',
    title: '轻量徒步装备清单：一日路线带什么', subtitle: '山野电台',
    summary: '防风外套、饮水、离线地图，轻量不等于将就。',
    author: '阿岸', durationSeconds: 231, publishedDaysAgo: 3,
    body: '一日徒步真正需要带什么？这期视频把背包倒在桌上，一件件称重。\n\n从 28 升轻量背包到防雨罩与登山杖挂点，给不赶路的周末准备一份可执行的清单。',
  },
  {
    id: 'bili_food_1', memberId: 'bilili', type: 'video', topicId: 'food', category: '美食',
    title: '手冲咖啡的三个水温细节', subtitle: '厨房来信',
    summary: '同样一包豆子，水温差两度，为什么味道完全不同？',
    author: '阿澄', durationSeconds: 186, publishedDaysAgo: 0,
    body: '深烘和浅烘需要不同的水温，闷蒸时间也会改变萃取。\n\n这期视频用一支细口手冲壶和一个陶瓷滤杯，演示三种水温下的咖啡味道差异，并给出新手可以直接照做的时间表。',
  },
  {
    id: 'bili_food_2', memberId: 'bilili', type: 'video', topicId: 'food', category: '美食',
    title: '十分钟做完一顿工作日晚餐', subtitle: '一人食日记',
    summary: '一口 20 厘米不粘锅，五顿不重样的工作日下班晚餐。',
    author: '闻溪', durationSeconds: 203, publishedDaysAgo: 2,
    body: '下班回到家，买菜、备菜、洗碗都想省掉一点时间。\n\n这期视频用一口 20 厘米不粘小锅，做五顿十分钟就能端上桌的晚餐，并分享一份可以一次买齐的食材清单。',
  },

  {
    id: 'wb_finance_1', memberId: 'weibobo', type: 'post', topicId: 'finance', category: '财经',
    title: '降息预期落空后，普通人的钱包先感到什么', subtitle: '从房贷、存款到消费计划',
    summary: '宏观政策并不遥远，它沿着房贷重定价、存款利率和消费信心，落到每个家庭的月度预算。',
    author: '闻溪', publishedDaysAgo: 0,
    body: '央行是否降息，看起来离日常生活很远。但当你打开手机银行，看到房贷重定价日、存款利率和理财收益时，宏观政策已经坐到了你的餐桌旁。\n\n先把家庭现金流表列清楚：哪些钱三个月内要用，哪些钱可以放一年，哪些钱可以承受波动。',
  },
  {
    id: 'wb_finance_2', memberId: 'weibobo', type: 'post', topicId: 'finance', category: '商业',
    title: '一家社区面包店，如何用现金流熬过淡季', subtitle: '小店经营里的三张表',
    summary: '没有融资，没有爆款：靠三张表和一份“慢扩张”清单，撑过每年最难的两个月。',
    author: '程一舟', publishedDaysAgo: 1,
    body: '每年七月，社区面包店的流水都会下滑两成。主理人做的第一件事不是促销，而是把店里的账拆成三张表：每天卖出去多少、扔掉多少、离发工资还有几天。\n\n第二件事是给扩张踩刹车。省下的装修款变成了三个月的现金安全垫。',
  },
  {
    id: 'wb_tech_1', memberId: 'weibobo', type: 'post', topicId: 'tech', category: '数码',
    title: '云岚降噪耳机上手：通勤路上的安静值多少钱', subtitle: '数码上手记',
    summary: '把降噪、续航和重量放在一起看，一副耳机怎样改变每天四十分钟的通勤。',
    author: '阿澄', publishedDaysAgo: 0,
    body: '早高峰地铁的车厢噪声，常常比你想的更消耗精力。云岚降噪耳机把主动降噪、四十小时续航和 210 克重量放在了一起。\n\n一周实际使用后，最让人满意的不是参数，而是摘下耳机时才发现，原来通勤可以这么安静。',
  },
  {
    id: 'wb_tech_2', memberId: 'weibobo', type: 'post', topicId: 'tech', category: '数码',
    title: '轻羽机械键盘：把桌面留出一点空', subtitle: '桌面改造',
    summary: '84 键布局、三模连接、热插拔轴座，一把键盘怎样重新安排你的桌面。',
    author: '闻溪', publishedDaysAgo: 2,
    body: '桌面越来越小，想要的却越来越多。84 键布局把数字键区收掉，却保留了方向键和常用功能键。\n\n轻羽机械键盘支持有线、蓝牙和 2.4G 三模连接，热插拔轴座让换轴像换笔芯一样简单。',
  },
  {
    id: 'wb_travel_1', memberId: 'weibobo', type: 'post', topicId: 'travel', category: '旅行',
    title: '两天一夜，装进一只 20 寸登机箱', subtitle: '轻装出发',
    summary: '短途旅行不需要大箱子：一份 20 寸登机箱的打包清单，和三个让旅途更轻松的选择。',
    author: '阿岸', publishedDaysAgo: 1,
    body: '周末旅行的长度，恰好是一只 20 寸登机箱能装下的两到三天。\n\n轻量箱体、静音万向轮和可扩展拉链仓，让“先去菜市场，再找住处”的随意行程也能从容出发。',
  },
  {
    id: 'wb_travel_2', memberId: 'weibobo', type: 'post', topicId: 'travel', category: '摄影',
    title: '等光的人：清晨街头摄影的三个练习', subtitle: '取景框外',
    summary: '不背参数表，从等光、找层次、留一点空开始，每天只认真拍一张照片。',
    author: '阿岸', publishedDaysAgo: 3,
    body: '正午的强光最容易让旅行照片失败。真正让人记住一座城市的，往往是清晨六点的蒸汽和傍晚七点的最后一层金色。\n\n带上一台轻便微单，从今天的三个练习开始：等光、找层次、留白。',
  },
  {
    id: 'wb_culture_1', memberId: 'weibobo', type: 'post', topicId: 'culture', category: '文化',
    title: '重读一本旧书，像和过去的自己见面', subtitle: '书页里的批注',
    summary: '同一本书在不同年纪重读，会读出不同的句子，也会遇见当时的自己。',
    author: '林知远', publishedDaysAgo: 1,
    body: '整理书架时翻出一本大学时买的书，书脊已经发白，扉页上写着“要记得看日落”。\n\n重读旧书有一种奇妙的错位感：当年匆匆掠过的一页，现在却让人停下来很久。不是因为书变了，而是读它的人带上了新的经历。',
  },
  {
    id: 'wb_culture_2', memberId: 'weibobo', type: 'post', topicId: 'culture', category: '艺术',
    title: '博物馆排队两小时，怎样才算没有白来', subtitle: '看展手记',
    summary: '把“看完”换成“看进去”：在一幅画前多停留三分钟，会看到不一样的东西。',
    author: '闻溪', publishedDaysAgo: 4,
    body: '许多人手里拿着攻略，计划两小时看完十二个展厅。但艺术并不擅长配合效率。\n\n在一幅画前停留三分钟和三十秒，看到的几乎是两个不同的东西。下次走进去，不妨选一件最吸引你的作品，围着它走一圈。',
  },
  {
    id: 'wb_sports_1', memberId: 'weibobo', type: 'post', topicId: 'sports', category: '运动',
    title: '第一次半马：前五公里请慢一点', subtitle: '跑步笔记',
    summary: '从五公里到 21.0975 公里，一份四周备赛表和三种配速策略。',
    author: '程一舟', publishedDaysAgo: 0,
    body: '第一次跑半马，最常见的错误是前五公里跑太快。比赛日的目标不是赢过别人，而是稳定地跑完 21.0975 公里。\n\n一份四周备赛表、三种配速策略，以及赛后的恢复建议。',
  },
  {
    id: 'wb_sports_2', memberId: 'weibobo', type: 'post', topicId: 'sports', category: '户外',
    title: '一日徒步，背包里真正需要带什么', subtitle: '山野清单',
    summary: '轻量不等于将就：防风外套、饮水、离线地图，把背包一件件称重。',
    author: '阿岸', publishedDaysAgo: 2,
    body: '一日徒步真正需要带什么？把 28 升轻量背包倒在桌上，一件件称重。\n\n防风外套、饮水、离线地图和一份轻量食物，足够支撑一个不赶路的周末。',
  },
  {
    id: 'wb_food_1', memberId: 'weibobo', type: 'post', topicId: 'food', category: '美食',
    title: '手冲咖啡：水温差两度，味道差多少', subtitle: '厨房来信',
    summary: '深烘和浅烘需要不同的水温，闷蒸时间也会改变萃取。',
    author: '阿澄', publishedDaysAgo: 0,
    body: '同样一包豆子，水温差两度，味道可能完全不同。\n\n用一支细口手冲壶和一个陶瓷滤杯，试试三种水温下的萃取差异，并把新手可以直接照做的时间表记下来。',
  },
  {
    id: 'wb_food_2', memberId: 'weibobo', type: 'post', topicId: 'food', category: '美食',
    title: '一口小锅，五顿工作日晚餐', subtitle: '一人食日记',
    summary: '20 厘米不粘小锅，导热快、好清洗，做一顿十分钟的晚餐刚刚好。',
    author: '闻溪', publishedDaysAgo: 3,
    body: '下班回到家，买菜、备菜、洗碗都想省掉一点时间。\n\n一口 20 厘米不粘小锅，五顿十分钟就能端上桌的晚餐，以及一份可以一次买齐的食材清单。',
  },
];

export const READERS = [
  {
    username: 'xiaolin',
    email: 'xiaolin@zhitou.test',
    displayName: '小林',
    password: 'demo123',
    personalizationEnabled: true,
  },
  {
    username: 'xiaozhou',
    email: 'xiaozhou@zhitou.test',
    displayName: '小周',
    password: 'demo123',
    personalizationEnabled: true,
  },
  {
    username: 'xiaobai',
    email: 'xiaobai@zhitou.test',
    displayName: '小白',
    password: 'demo123',
    personalizationEnabled: true,
  },
];

/** Local merchant operator: lives only in Taobaobao's users table. */
export const MERCHANT_USERS = [
  {
    email: 'merchant@taobaobao.test',
    password: 'demo123',
    displayName: '淘宝宝商家',
    username: 'merchant',
  },
];

export const ADMIN_USERS = [
  {
    username: 'admin',
    email: 'admin@zhitou.test',
    displayName: '知投管理员',
    password: 'admin123',
    role: 'admin',
    memberId: null,
  },
  {
    username: 'advertiser',
    email: 'advertiser@zhitou.test',
    displayName: '淘宝宝广告投放商',
    password: 'demo123',
    role: 'advertiser',
    memberId: 'taobaobao',
  },
  {
    username: 'publisher_bilili',
    email: 'publisher_bilili@zhitou.test',
    displayName: 'bilili 广告位提供者',
    password: 'demo123',
    role: 'publisher',
    memberId: 'bilili',
  },
  {
    username: 'publisher_weibobo',
    email: 'publisher_weibobo@zhitou.test',
    displayName: '微博博 广告位提供者',
    password: 'demo123',
    role: 'publisher',
    memberId: 'weibobo',
  },
];

/**
 * Seed campaign plan (product-based). Every approved topic has at least one
 * approved product ad; extas add one pending and one paused plan.
 */
export const SEED_CAMPAIGN_PLAN = [
  ...PRODUCTS.map((product, index) => ({
    productId: product.productId,
    reviewStatus: 'APPROVED',
    paused: false,
    priority: [0.5, 0.6, 0.7][index % 3],
    totalBudgetCents: 100000,
    frequencyPerDay: 3,
  })),
  {
    productId: 'tb_p_003',
    reviewStatus: 'PENDING_REVIEW',
    paused: false,
    priority: 0.6,
    totalBudgetCents: 60000,
    frequencyPerDay: 3,
  },
  {
    productId: 'tb_p_005',
    reviewStatus: 'APPROVED',
    paused: true,
    priority: 0.55,
    totalBudgetCents: 60000,
    frequencyPerDay: 3,
  },
];
