import { createSignal, For } from 'solid-js';

function Details(props) {
    return <>
        <p class="min desc">{props.post.description}</p>
        <p class="min date"><small>{props.post.date}</small></p>
    </>;
}

function Summary(props) {
    return <>
        <h5 class="min heading">
            {props.linked
                ? <a class="min link" href={props.post.route}>{props.post.title}</a>
                : <span class="min link">{props.post.title}</span>}
        </h5>
        <Details post={props.post} />
    </>;
}

function Post(props) {
    return <li class="min post post-min">
        <Summary post={props.post} linked />
    </li>;
}

function Post_card(props) {
    return <li class="min post post-min">
        <a class="post-card" href={props.post.route}>
            <Summary post={props.post} />
        </a>
    </li>;
}

function Post_expand(props) {
    const [expanded, setExpanded] = createSignal(false);
    const Content = props.post.import;
    return <li class={expanded() ? 'post post-max' : 'min post post-min'}>
        <h5 class="min heading">
            <button type="button" class="post-toggle" aria-expanded={expanded()}
                onClick={() => setExpanded(!expanded())}>
                {props.post.title}
            </button>
        </h5>
        {expanded() ? <Content /> : <Details post={props.post} />}
    </li>;
}

function Post_max(props) {
    const Content = props.post.import;
    return Content ? <li class="post post-max"><Content /></li> : <Post post={props.post} />;
}

function Post_static(props) {
    return <li class="min post post-min-static">
        <Summary post={props.post} />
    </li>;
}

const post_map = {
    title: Post,
    card: Post_card,
    expand: Post_expand,
    'static-max': Post_max,
    'static-min': Post_static,
};

export default function List(props) {
    return <ul>
        <For each={props.category
            ? props.list.filter(post => post.keywords?.includes(props.category))
            : props.list}>
            {post => {
                const Component = post_map[post.linkmode] || Post;
                return <Component post={post} />;
            }}
        </For>
    </ul>;
}

export { Post };
