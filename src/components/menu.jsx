import { For } from 'solid-js';
import { useLocation } from '@solidjs/router';

export default function Menu(props) {
    const location = useLocation();
    const space = props.l ? '\u00a0' : '';
    return (
        <div class="menu">
            <For each={props.links}>
                {(link, i) => (
                    <a href={link.path}
                        class={(i() === 0 ? 'menu-title' : 'menu-sub')
                            + (i() !== 0 && props.u && location.pathname === link.path ? ' menu-sel' : '')
                            + (link.class ? ' ' + link.class : '')}>
                        {i() === 0 ? link.name : location.pathname === link.path
                            ? (props.l || '') + link.name + (props.r || '')
                            : space + link.name + space}
                    </a>
                )}
            </For>
        </div>
    );
}
