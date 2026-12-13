import About from './site/about.mdx';
import Index from './site/index.mdx';
import Hm from './site/projects/hm.mdx';
import Index_projects from './site/projects/index.jsx';
import Portaudio_Wrapper from './site/projects/Portaudio_Wrapper.mdx';
import Soundlib from './site/projects/soundlib.mdx';
import Tmp_template from './components/template.jsx';

const routes = [
    { path: '/about', component: () => <Tmp_template><About/></Tmp_template> },
    { path: '/', component: () => <Tmp_template><Index/></Tmp_template> },
    { path: '/projects/hm', component: () => <Tmp_template><Hm/></Tmp_template> },
    { path: '/projects', component: () => <Tmp_template><Index_projects/></Tmp_template> },
    { path: '/projects/Portaudio_Wrapper', component: Portaudio_Wrapper },
    { path: '/projects/soundlib', component: Soundlib },
];

export default routes;