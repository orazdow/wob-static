import List from './../../components/wob-components.jsx';

{/* @template  template.jsx  */}

const posts = [
    {
        "name": "hm.mdx",
        "title": "yopage",
        "linkmode": "static-min",
        "date": "2025-05-15",
        "description": "yoyoyo",
        "index": 0,
        "min": true,
        "route": "/projects/hm",
        "timecode": 1747281600000
    },
    {
        "name": "soundlib.mdx",
        "title": "sound-lib",
        "linkmode": "title",
        "date": "2019-04-04",
        "description": "audio library",
        "index": 1,
        "min": true,
        "route": "/projects/soundlib",
        "timecode": 1554350400000
    },
    {
        "name": "Portaudio_Wrapper.mdx",
        "title": "Portaudio Wrapper",
        "linkmode": "title",
        "min": true,
        "route": "/projects/Portaudio_Wrapper",
        "timecode": 0
    }
];

export default function f(props){
    return(<List list={posts} category={props.category}/>);
}
