import { render } from '@solidjs/web';
import { createRouter } from '@solidjs/router';
import routes from './routes.jsx';

const Router = createRouter({ routes });
render(() => <Router />, document.getElementById('root'));
