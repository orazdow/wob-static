import dirTree from 'directory-tree';
import path from 'path';
import fs from 'fs';

function routeAsset(el, baseroute){
    if (/\.(js|jsx|md|mdx)$/i.test(el.name)){
        let srcpath = path.resolve(el.path).replaceAll(path.sep, '/');
        let name = el.name.replace(/\.(js|jsx|mdx|md)$/i, '');
        if (/(\.list$|\.noroute$|\.component$)/i.test(name)) return;
        name = name[0].toUpperCase()+name.substring(1).replace('.', '_');

        let route = el.path.substring(el.path.indexOf(baseroute)+baseroute.length);
        route = route.substring(0, route.lastIndexOf('.'));
        if(route.toLowerCase().endsWith('index')){
            route = route.substring(0, route.lastIndexOf('/')) || '/';
        }
        let indexp = route.substring(route.lastIndexOf('/')+1);
        if(name.toLowerCase().endsWith('index')) name = 'Index';
        if(name == 'Index' && indexp) name += '_'+indexp;
        if(name && route){
            return {name: name, route: route, path: srcpath};
        }
    }
}

function checkDuplicates(list){
    const seen = new Map(), res = [];
    let i = 0;
    for(let el of list){
        const route=el.route,file=el.path.slice(el.path.lastIndexOf('/')+1);
        if(seen.has(route)){
            const orig = seen.get(route).filename;
            console.log(`-- multiple mappings to ${route} : 
                ( ${orig}, ${file} ) skipping ${file}! --\n`);
            continue;
        }
        seen.set(route,{name:el.name,filename:file});
        const dupe=res.find(e=>e.name==el.name);
        if(dupe){
            console.log(`duplicate name ${el.name}: ${dupe.route}, ${route}`);
            const parts=route.split('/'),parent=parts[parts.length-2];
            if(parent&&`${el.name}_${parent}`!==dupe.name){
                el.name+=`_${parent}`;
            }else{
                el.name+=`_${i++}`;
            }
            console.log(`renaming: ${route} -> ${el.name}`);
        }
        res.push(el);
    }
    return res;
}

async function checkTemplates(list, baseroute) {
    const templates = {}, found = [];
    for (const el of list) {
        const str = await fs.promises.readFile(el.path, 'utf8');
        const m = str.match(/(?<=@template)(.+?)(?=\*\/)/gsmi)?.[0]?.trim();
        if (m) {
            if (found.indexOf(m) < 0 && /\.(js|jsx|mdx)$/.test(m)) {
                const idx = baseroute.search('src');
                if (idx > 0) {
                    const dir  = baseroute.slice(0, idx+3) + '/components/' + m;
                    const name = 'Tmp_' + m.slice(0, m.lastIndexOf('.'));
                    templates[m] = { name, path: dir };
                    found.push(m);
                    el.template = name;
                }
            } else if (templates[m]) {
                el.template = templates[m].name;
            }
        }
        const rt = str.match(/(?<=@route)(.+?)(?=\*\/)/gsmi)?.[0]?.trim();
        if (rt) {
            console.log('\n@route: overriding', el.route + ' -> ' + rt);
            el.route = rt;
        }
    }
    const a = Object.values(templates);
    return a.length ? a : undefined;
}

function routeStr(list){
    let str = '';
    for(let el of list){
        str += el.template ?
        `    { path: '${el.route}', component: () => <${el.template}><${el.name}/></${el.template}> },\n` :
        `    { path: '${el.route}', component: ${el.name} },\n`;
    }
    return `const routes = [\n${str}];`
}

function importStr(list){
    let str = '';
    for(let el of list){
        const relative = path.relative(path.resolve('src'), el.path).replaceAll(path.sep, '/');
        str += `import ${el.name} from './${relative}';\n`;
    }
    return str;
}

function dfs(arr, list, cb){
    cb(arr);
    for(let el of arr){     
        if(el.children)
            dfs(el.children, list, cb);
    }
}

async function buildRoutes(baseroute){
    baseroute = path.resolve(baseroute).replaceAll(path.sep, '/');
    let list = [];
    let tree = dirTree(baseroute);
    if(!tree){
        console.log('Error: could not resolve', baseroute, '\n');
        return;
    }
    dfs(tree.children, list, (arr)=>{
        let dir = [], skip = false;
        for(let el of arr){
            el.path = el.path.replaceAll(path.sep, '/');
            let e = routeAsset(el, baseroute);
            if(e){
                if(e.name) dir.push(e);
                else skip = true;
            }
        }
        if(!skip) list.push(...dir);
    });

    let a = checkDuplicates(list);
    let templates = await checkTemplates(a, baseroute); 
    a = a.filter(el => el.route != 'none')
    let import_str = importStr(a);
    if (templates) import_str += importStr(templates);
    let route_str = routeStr(a);

    let str = import_str+'\n'+route_str+'\n\nexport default routes;';
    try{
        if (!fs.existsSync('./src/routes.jsx') || await fs.promises.readFile('./src/routes.jsx', 'utf8') !== str)
            await fs.promises.writeFile('./src/routes.jsx', str);
        console.log('\nwrote to src/routes.jsx:\n\n'+route_str+'\n');
    }
    catch(err){
        console.log(err);
    }
}

export default buildRoutes;
