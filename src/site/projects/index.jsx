import List from './../../components/wob-components.jsx';

{/* @template  template.jsx  */}

const posts = [
    {
        "name": "Portaudio_Wrapper.mdx",
        "title": "Portaudio Wrapper",
        "linkmode": "title",
        "min": true,
        "route": "/projects/Portaudio_Wrapper",
        "timecode": 0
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
    }
];

export default function f(props){
    return(<List list={posts} category={props.category}/>);
}
