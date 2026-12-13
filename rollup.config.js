import { mkdirSync, writeFileSync, copyFileSync, cpSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compile } from 'sass';
import { nodeResolve } from '@rollup/plugin-node-resolve';
import { babel } from '@rollup/plugin-babel';
import mdx from '@mdx-js/rollup';
import remarkGfm from 'remark-gfm';
import rehypeWrap from 'rehype-wrap';
import serve from 'rollup-plugin-serve';
import livereload from 'rollup-plugin-livereload';

import buildLists from './scripts/build-lists.js';
import buildRoutes from './scripts/build-routes.js';

const watching = !!process.env.ROLLUP_WATCH;

async function prebuildSite() {
    await buildLists('src/site');
    await buildRoutes('src/site');
}

export default (args) => {
    const port = Number(args.port || 3000);
    delete args.port;
    return {
    input: 'src/index.jsx',
    output: { dir: 'dist', entryFileNames: 'bundle.js', format: 'es' },
    plugins: [
        {
            name: 'prebuild',
            async buildStart() {
                await prebuildSite();
                mkdirSync('dist', { recursive: true });
                copyFileSync('index.html', 'dist/index.html');
                copyFileSync('index.html', 'dist/404.html');
                cpSync('src/img', 'dist/img', { recursive: true });
                this.addWatchFile('index.html');

                const css = compile('src/css/global.scss');
                writeFileSync('dist/styles.css', css.css);
                for (const file of css.loadedUrls) this.addWatchFile(fileURLToPath(file));
            },
        },
        mdx({
            format: 'mdx', mdxExtensions: ['.md', '.mdx'], jsxImportSource: '@solidjs/h',
            elementAttributeNameCase: 'html', stylePropertyNameCase: 'css',
            remarkPlugins: [remarkGfm],
            rehypePlugins: [[rehypeWrap, { wrapper: '.markdown-content' }]],
        }),
        nodeResolve({ browser: true }),
        babel({
            babelHelpers: 'bundled',
            extensions: ['.js', '.jsx', '.md', '.mdx'],
            exclude: 'node_modules/**',
            plugins: ['@solidjs/babel-plugin'],
        }),
        watching && serve(
            { contentBase: 'dist', historyApiFallback: '/404.html', port, open: true }),
        watching && livereload('dist'),
    ],
    };
};
