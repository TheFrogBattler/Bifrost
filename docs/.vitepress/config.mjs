import { defineConfig } from 'vitepress'

export default defineConfig({
  title: "Bifrost",
  description: "Multi-Agent AI Desktop Interface",
  themeConfig: {
    nav: [
      { text: 'Home', link: '/' },
      { text: 'Overview', link: '/project-overview' },
      { text: 'Architecture', link: '/architecture' },
      { text: 'API Reference', link: '/api-reference' },
      { text: 'Engineering Log', link: '/engineering-log' }
    ],

    sidebar: [
      {
        text: 'Documentation',
        items: [
          { text: 'Project Overview', link: '/project-overview' },
          { text: 'Architecture & Data Flow', link: '/architecture' },
          { text: 'API & IPC Reference', link: '/api-reference' },
          { text: 'Engineering Log & Audit', link: '/engineering-log' }
        ]
      }
    ],

    socialLinks: [
      { icon: 'github', link: 'https://github.com/TheHeroicFrog1/Bifrost' }
    ]
  }
})
