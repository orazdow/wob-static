import { render } from '@solidjs/web';
import { createRouter } from '@solidjs/router';
import routes from './routes.jsx';

const Router = createRouter({ routes });
render(() => <div class="main-view"><Router /></div>, document.getElementById('root'));
