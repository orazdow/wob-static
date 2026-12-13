import dirTree from "directory-tree";
import fs from "fs";
import path from "path";
import {parseDate, sortList, overrideIndices} from './parsedate.js';


function importStr(imports, destfile){
    let str = ''
    for(let a of imports){
        const relative = path.relative(path.dirname(destfile), a[1]).replaceAll(path.sep, '/');
        str += `import ${a[0]} from './${relative}';\n`;
    }
    return str; 
}

function unquoteImport(str){
    let reg = /(?<="import"\s*?:\s*?)"(.*)"(>?,|\n)/gm;
    return str.replace(reg, s => s.replaceAll('"',''))
}

function buildStr(liststr, importstr, destfile){
    let str =''; 
    let components = './' + path.relative(path.dirname(destfile), path.resolve('src/components')).replaceAll(path.sep, '/');
    str += `import List from \'${components}/wob-components.jsx\';\n`;
    str += importstr || '';
    str += '\nconst posts = '+liststr+';\n';
    str += '\nexport default function f(props){\n';
    str += '    return(<List list={posts} category={props.category}/>);\n}\n'
    return str;
}

const proto = {
    title: '',
    linkmode: ['title', 'card', 'expand', 'static-max', 'static-min'],
    date: '',
    description: '',
    index: undefined,
    keywords: ["a", "b", "c"]
};

const replaceUnderscore = true;

function toKeyValuePairs(block) {
  return block
    .split('\n')
    .map(line => line.replace(/[\x00-\x1F\x7F]/g, '').trim())
    .filter(line => line.includes(':'))
    .map(line => {
        const [key, ...rest] = line.split(':');
        return [key.trim(), rest.join(':').trim()];
    });
}

// get pragma comment block
async function getPragma(el){
    let str = await fs.promises.readFile(el.path, 'utf8');
    let m = str.match(/(?<=@pragma)(.+?)(?=\*\/)/gsmi)?.[0];
    let o = {
        title: validate('', 'title', el),
        linkmode: 'title'
    };
    if(!m) return o;
    let pragmas = toKeyValuePairs(m);
    let protokeys = Object.keys(proto);
    for(let p of pragmas){
        let key = p[0].toLowerCase();
        if(protokeys.includes(key)){
            o[key] = validate(p[1], key, el);
        }else console.log('unrecognized pragma key:', key);
    }

    let r = str.match(/(?<=@route)(.+?)(?=\*\/)/gsmi)?.[0];
    if(r) el.endpoint = r.trim();
    return o;
}

async function getListParams(path){
    let obj = {template: '', pragma: ''};
    try{
        let str = await fs.promises.readFile(path, 'utf8');
        let m_t = str.match(/(?<=@template)(.+?)(?=\*\/)/gsmi)?.[0];
        if(m_t) obj.template = `\n{/* @template ${m_t} */}\n`;
    }catch(err){console.log(err);}  
    return obj;
}
 
// validate some pragma values
function validate(value, key, el){
    switch(key){
    case 'title':
        if(!value){
            value = el.name.substring(0, el.name.lastIndexOf('.'));
            if(replaceUnderscore) value = value.replaceAll('_', ' ');
        }       
        break;
    case 'linkmode':
        if(!proto.linkmode.includes(value)){
            console.log('unrecognized pragma value:', 'linkmode :', value, '\n');
            value = 'title';
        }
        if(value === 'static-max' || value === 'expand'){
            let name = el.name[0].toUpperCase()+el.name.substring(1).replace('.','_');
            el.import = [name, el.path];
        }
        break;
    case 'index':
        value = +value;
        break;
    case 'keywords':
        value = JSON.parse(value);
        break;
    }
    return value;
}

// get files for list
function listFiles(dirpath) {
	let a = dirTree(dirpath).children || [];
    // posix path
    a.forEach((el)=>{ el.path = el.path.replaceAll(path.sep, '/')});
	// accept js jsx md mdx	
	return a.filter((el)=> /\.(js|jsx|md|mdx)$/.test(el.name))
	// ignore .noroute markers
	.filter((el)=> !/\.noroute\./i.test(el.name))
	// ignore .list file
	.filter(e => (e.name.split('.')[1]||'').toLowerCase()!= 'list');
}

// write list component file
async function writeIndex(filepath, basepath){
    let srcpath = filepath.substring(0,filepath.lastIndexOf('/'));
    let destfile = filepath.replace('.list', '').replace(/\.js$/, '.jsx');
    let destname = destfile.substring(destfile.lastIndexOf('/')+1);
    // get files for list, exclude index components
    let list = listFiles(srcpath);
    list = list.filter((el)=>el.name.split('.')[0].toLowerCase()!= 'index');
    let imports = [];
    // get pragmas, routes
    for(let el of list){
        el = Object.assign(el, await getPragma(el));
        el.min = el.linkmode != 'static-max';    
        if(el.endpoint){
            el.route = el.endpoint;
            delete el.endpoint;
        }else{
            el.route = el.path.substring(el.path.indexOf(basepath)+basepath.length);
            el.route = el.route.substring(0,el.route.lastIndexOf('.'));
        }
        // parse date params
        let d = parseDate(el.date);
        if(d.err) console.log(el.title, d.err);
        el.timecode = d.epoch || 0;
        delete el.path;
        if(el.import){
            imports.push(el.import);
            el.import = el.import[0];
        }
    }
    // sort list
    list = list.filter(el=> el.route != 'none');
    list.sort(sortList);
    overrideIndices(list)
    console.log(list)
    // get template params in list file
    let params = await getListParams(filepath);
    // write list index file
    let str = JSON.stringify(list, null, 4);
    let istr = importStr(imports, destfile) + (params.template);
    let s = buildStr(str, istr, destfile);
    if(imports.length) s = unquoteImport(s);
    try{
        if (!fs.existsSync(destfile) || await fs.promises.readFile(destfile, 'utf8') !== s)
            await fs.promises.writeFile(destfile, s);
        console.log('wrote:', destfile, '\n');
    }
    catch(err){
        console.log(err);
    }
}

function dfs(arr, cb){
    for(let el of arr){     
        cb(el)
        if(el.children)
            dfs(el.children, cb);
    }
}

async function buildLists(basepath){
    basepath = path.resolve(basepath).replaceAll(path.sep, '/');
    let a = dirTree(basepath);
    let listfiles = [];
    if(!a){
        console.log('null path:', basepath);
        return;
    };
    dfs(a.children, (el)=>{
        el.path = el.path.replaceAll(path.sep, '/');
        let s = el.name.split('.')[1];
        if(s && s.toLowerCase() == 'list'){
            listfiles.push(el.path);
            console.log(el.path);
        }
    });
    for(let file of listfiles){
        await writeIndex(file, basepath);
    }
}

export default buildLists;
