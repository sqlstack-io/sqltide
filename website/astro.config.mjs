import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import starlight from '@astrojs/starlight';
import { pluginLineNumbers } from '@expressive-code/plugin-line-numbers';
import sitemap from '@astrojs/sitemap';
import starlightLlmsTxt from 'starlight-llms-txt';
import { sidebar, redirects } from './src/navigation.mjs';
import { sqltideDark, sqltideLight } from './src/code-themes.mjs';
import mintlifyContent from './src/mintlify-content.mjs';
import fingerprintAssets from './src/fingerprint-assets.mjs';

export default defineConfig({
  site: 'https://sqltide.io',
  redirects,
  markdown: { processor: unified({ remarkPlugins: [mintlifyContent] }) },
  integrations: [sitemap({ customPages: ['https://sqltide.io/'] }), starlight({
    title: 'SQLTide',
    description: 'Declarative SQL streaming pipelines for ClickHouse.',
    logo: { light: './src/assets/logo-light.png', dark: './src/assets/logo-dark.png', replacesTitle: true },
    favicon: '/assets/sqltide.png',
    head: [
      // Fetch the fonts with the page, so text doesn't paint in a fallback and then swap.
      { tag: 'link', attrs: { rel: 'preload', href: '/fonts/inter-latin-wght-normal.woff2', as: 'font', type: 'font/woff2', crossorigin: '' } },
      { tag: 'link', attrs: { rel: 'preload', href: '/fonts/ibm-plex-mono-latin-400-normal.woff2', as: 'font', type: 'font/woff2', crossorigin: '' } },
      { tag: 'link', attrs: { rel: 'preload', href: '/fonts/ibm-plex-mono-latin-500-normal.woff2', as: 'font', type: 'font/woff2', crossorigin: '' } },
      { tag: 'link', attrs: { rel: 'preload', href: '/fonts/space-grotesk-latin-wght-normal.woff2', as: 'font', type: 'font/woff2', crossorigin: '' } },
      { tag: 'meta', attrs: { property: 'og:image', content: 'https://sqltide.io/assets/og-sqltide-card.png' } },
      { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
      { tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
      { tag: 'meta', attrs: { property: 'og:image:alt', content: 'SQLTide. Change streaming pipelines without downtime. Streaming pipelines for ClickHouse.' } },
      { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
      { tag: 'meta', attrs: { name: 'twitter:image', content: 'https://sqltide.io/assets/og-sqltide-card.png' } },
    ],
    social: [
      { icon: 'github', label: 'SQLTide on GitHub', href: 'https://github.com/sqlstack-io/sqltide' },
      { icon: 'discord', label: 'SQLTide on Discord', href: 'https://discord.com/invite/gATNYuBK6' },
    ],
    components: {
      PageFrame: './src/components/PageFrame.astro',
      TwoColumnContent: './src/components/TwoColumnContent.astro',
      Header: './src/components/Header.astro',
      PageTitle: './src/components/PageTitle.astro',
      SiteTitle: './src/components/SiteTitle.astro',
      Pagination: './src/components/Pagination.astro',
      Footer: './src/components/Footer.astro',
      ThemeSelect: './src/components/ThemeSelect.astro',
    },
    customCss: ['./src/styles/fonts.css', './src/styles/sqltide.css'],
    expressiveCode: {
      themes: [sqltideDark, sqltideLight],
      plugins: [pluginLineNumbers(), {
        name: 'keyboard-scrollable-code',
        hooks: { postprocessRenderedBlock: ({ renderData }) => {
          const visit = (node) => {
            if (node.tagName === 'pre') node.properties.tabIndex = 0;
            node.children?.forEach(visit);
          };
          visit(renderData.blockAst);
        } },
      }],
      defaultProps: {
        showLineNumbers: true,
        // Command output has no line numbers.
        overridesByLang: {
          'bash,sh,shell,zsh': { frame: 'none' },
          'console,text,txt,plaintext,ansi': { frame: 'none', showLineNumbers: false },
        },
      },
      styleOverrides: {
        borderRadius: '0', borderWidth: '1px', borderColor: 'var(--sqb-line)',
        codeFontFamily: 'var(--sl-font-mono)', codeFontSize: '13px', codeLineHeight: '1.65',
        uiFontFamily: 'var(--sl-font)',
        frames: { shadowColor: 'transparent', frameBoxShadowCssValue: 'none' },
      },
    },
    sidebar,
    plugins: [starlightLlmsTxt({
      projectName: 'SQLTide',
      description: 'SQLTide compiles typed SQL into ClickHouse streaming pipelines, with explicit plans and retained-history replay.',
    })],
  }), fingerprintAssets()],
});
