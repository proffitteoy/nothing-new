// siteConfig.ts - 你的全站“控制中心”

export const navigationLinks = [
  { name: "项目", href: "/projects" },
  { name: "番剧", href: "/anime" },
  { name: "杂谈", href: "/chatter" },
  { name: "笔记", href: "/blog" },
  { name: "论文", href: "/papers" },
  { name: "友链", href: "/friends" },
  { name: "关于", href: "/about" },
] as const

export const aboutSections = [
  { id: "website", target: "about-website", label: "网站介绍", number: "01", file: "about.md" },
  {
    id: "engineering",
    target: "about-engineering",
    label: "工程身份",
    number: "02",
    file: "engineering.md",
  },
  {
    id: "research",
    target: "about-research",
    label: "研究身份",
    number: "03",
    file: "research.md",
  },
] as const

export function resolveNavigationHref(href: string, blogHref: string) {
  return href === "/blog" ? blogHref : href
}

export const siteConfig = {
  // 1. 网站标题与博主信息
  url: "https://nothing-new.cn",
  rssPath: "/rss.xml",
  title: "阿的宝藏之地",
  faviconUrl: "/avatar.jpg",
  authorName: "阿",
  bio: "把数学学习、研究笔记、数据建模项目和智能体工程实践放进同一个长期演化的个人站点里。",

  navTitle: "阿",

  // 👇 【新增】导航栏中间的那个后缀/分隔符（默认是 の）
  navSuffix: "の",

  navAfter: "宝藏之地",

  // 2. 头像设置 (支持网络链接，或将图片放入 public 文件夹后使用 "/me.jpg")
  avatarUrl: "/avatar",

  // 3. 文章默认封面图 (当 Markdown 没写 cover 时显示)
  defaultPostCover: "https://bu.dusays.com/2026/03/24/69c1e38b346cb.jpg",

  // 4. 歌单与社交链接
  cloudMusicIds: [
    "3313005946",
    "761594",
    "2669802224",
    "3405072664",
    "2693626963",
    "1809646618",
    "3361076230",
    "1859390262",
  ],
  social: {
    github: "https://github.com/proffitteoy",
    email: "84025375@qq.com",
    qq: "84025375",
    wechat: "-84025375",
  },

  friendLinkIssueUrl: "https://github.com/proffitteoy/nothing-new/issues/new",
  friendLinkApplyFormat:
    "名称：阿的宝藏之地\n简介：为学日益，为道日损\n链接：https://nothing-new.cn\n头像：https://nothing-new.cn/avatar",
}
