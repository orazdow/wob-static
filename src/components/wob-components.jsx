import { createSignal, For } from "solid-js";
// import { A } from "@solidjs/router";

function Post(props){
	return(
		<li class="min post post-min">
            <h5 class="min heading">
            <a class="min link" href={props.post.route}>{props.post.title}</a>
            </h5>  
            <p class="min desc">{props.post.description}</p> 
            <p class="min date"><small>{props.post.date}</small></p>      
        </li>
    );
}

function Post_card(props){
	return(
		<a class="min link" href={props.post.route}>
		<li class="min post post-min">
            <h5 class="min heading">
            {props.post.title}
            </h5>  
            <p class="min desc">{props.post.description}</p> 
            <p class="min date"><small>{props.post.date}</small></p>      
        </li>
        </a>
    );
}

// function Post_expand(props){
// 	const [max, setMax] = createSignal(false);
// 	const El = props.post.import;
// 	const toggle = ()=>{setMax(!max())};
// 	return(
// 		max() ?  <li onClick={toggle}> <El/> </li> :
// 		<li class="min post post-min" onClick={cb}>
//             <h5 class="min heading">
//             <A class="min link" href={props.post.route}>{props.post.title}</A>
//             </h5>  
//             <p class="min desc">{props.post.description}</p> 
//             <p class="min date"><small>{props.post.date}</small></p>      
//         </li>
//     );
// }

function Post_max(props){
	const El = props.post.import;
		return El ? <li> <El/> </li> : <Post post={props.post} />
}

function Post_static(props){
	return(
		<li class="min post post-min-static">
            <h5 class="min heading">
            <div class="min link">{props.post.title}</div>
            </h5>  
            <p class="min desc">{props.post.description}</p> 
            <p class="min date"><small>{props.post.date}</small></p>      
        </li>
    );
}

const post_map = {
	'title': Post, 
	'card': Post_card, 
	// 'expand': Post_expand, 
	'static-max': Post_max, 
	'static-min': Post_static
};

function filter(list, category) {
    return list.filter(el =>
        el.keywords && el.keywords.includes(category)
    );
}

function List(props){

	const arr = props.category ? 
		  filter(props.list, props.category) : props.list;

    return (
        <ul>
            <For each={arr}>
                {(el) => {
                    const El = post_map[el.linkmode];
                    return <El post={el} />;
                }}
            </For>
        </ul>
    );
}

// function Selector({children, Menu, hash}){
// 	useEffect(()=>{		
// 		window.addEventListener('popstate', event => { 
// 			setCategory(window.location.hash.substr(1)||'');
// 		});
// 	},[]);

// 	const [cat, setCategory] = useState(window.location.hash.substr(1)||'');

// 	const cb = (event) => {
// 		let val = event.target.getAttribute('value')||'';
// 		if(hash) window.location.hash = val;
// 		else setCategory(val);
// 	}

// 	return(
// 		<div>
// 		<Menu onclick={cb}/>
// 		{React.cloneElement(children, {category:cat})}
// 		</div>
// 	);
// }

export{List as default, Post}
