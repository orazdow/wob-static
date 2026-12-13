import { For } from 'solid-js';
import { useLocation } from '@solidjs/router';

export default function Menu(props) {
    const location = useLocation();
    const space = '\u00a0';
    return (
        <div class="menu">
            <For each={props.links}>
                {(link, i) => (
                    <a href={link.path}
                        class={link.class || (i() === 0 ? 'menu-title' : 'menu-sub')}>
                        {location.pathname === link.path
                            ? props.l + link.name + props.r
                            : space + link.name + space}
                    </a>
                )}
            </For>
        </div>
    );
}
