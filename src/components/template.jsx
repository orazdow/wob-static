import Menu from './menu.jsx';
import { useLocation } from '@solidjs/router';


const links = [
	{name: 'Ollie Razdow', path: '/'}, 
	{name: 'projects', path: '/projects'},
	{name: 'about', path: '/about'},
	{name: '', path: 'http://www.github.com/orazdow', class: 'gh-logo'}
];

export default function Home(props){
	const location = useLocation();
	return(
		<div class={location.pathname === '/' ? 'main-template home-page' : 'main-template'}>

			<Menu links={links} l="[" r="]"/>

			{props.children}

		</div>		
	);
}
