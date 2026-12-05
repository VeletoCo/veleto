import {defineConfig} from 'vite';
import {rm} from 'node:fs/promises';
import {resolve} from 'node:path';

// Vite's development fallback otherwise serves the storefront for a public directory URL.
function launchKitRoute(req,res,next){
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/launch-kit'){
    res.writeHead(308,{Location:`/launch-kit/${url.search}`});res.end();return;
  }
  if(url.pathname==='/launch-kit/')req.url=`/launch-kit/index.html${url.search}`;
  next();
}
export default defineConfig({
  plugins:[{
    name:'launch-kit-directory',
    configureServer(server){server.middlewares.use(launchKitRoute);}
  },{
    // The founder's launch kit holds internal costs and supplier plans. It stays in the repo
    // and on the local dev server, but is removed from every production build (dist/).
    name:'exclude-launch-kit-from-build',
    apply:'build',
    async closeBundle(){await rm(resolve('dist/launch-kit'),{recursive:true,force:true});}
  }]
});
