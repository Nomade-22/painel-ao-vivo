const $=id=>document.getElementById(id);
let version=-1;
let snapshot=null;
const METRIC_FRESH_MS=120000;
const dataAge=timestamp=>{
 const at=Number(timestamp)||0;
 return at?Math.max(0,Math.floor((Date.now()-at)/1000))+'s':'não recebido';
};
const formatNumber=n=>Number(n).toLocaleString('pt-BR');
function refreshCaptureHealth(data){
 const metrics=data.liveMetricas||{},last=Number(metrics.atualizadoEm)||0;
 const recent=last>0&&Date.now()-last<=METRIC_FRESH_MS;
 const metricValue=(id,key,money=false)=>{
  const value=metrics[key];
  $(id).textContent=!recent||value===null||value===undefined||value===''?'—':
   money?String(value):formatNumber(value);
 };
 for(const [id,key] of [['liveClicks','cliques'],['liveSales','vendas'],['liveViews','visualizacoes'],
  ['liveImpressions','exibicoesRegistradas'],['liveCartAdds','carrinhos'],
  ['liveLikes','curtidas'],['liveShares','compartilhamentos']])metricValue(id,key);
 metricValue('liveGMV','gmv',true);
 const note=last?'Última métrica há '+dataAge(last)+'. ':'Nenhuma métrica capturada. ';
 $('metricsFreshness').textContent=(recent?'● Dados recentes. ':last?'⚠ Métricas antigas não são exibidas como atuais. ':'○ Aguardando dados. ')+note+
  '* Interações exibidas são apenas eventos recentes. client_show_cnt é um campo técnico, não uma contagem de pessoas únicas.';
 const setHealth=(id,kind,message)=>{
  const el=$(id);if(!el)return;
  el.className=kind;el.textContent=message;
 };
 setHealth('healthMetrics',recent?'ok':last?'stale':'off',recent?'● Métricas atualizadas há '+dataAge(last):
   last?'⚠ Última métrica há '+dataAge(last):'○ Métricas: aguardando');
 const catalog=Array.isArray(data.catalogo)?data.catalogo:[];
 const fromTikTok=catalog.filter(p=>p.origem==='tiktok');
 const updatedAt=Math.max(0,...fromTikTok.map(p=>Number(p.atualizadoEm)||0));
 const catalogFresh=updatedAt>0&&Date.now()-updatedAt<=300000;
 setHealth('healthCatalog',fromTikTok.length?(catalogFresh?'ok':'stale'):'off',
  fromTikTok.length?(catalogFresh?'●':'⚠')+' Sacolinha: '+fromTikTok.length+' itens TikTok · última leitura há '+dataAge(updatedAt):
  catalog.length?'○ '+catalog.length+' itens cadastrados manualmente':'○ Sacolinha: aguardando');
 const events=Array.isArray(data.liveEventos)?data.liveEventos:[];
 const lastEvent=Math.max(0,...events.map(e=>Number(e.recebidoEm)||0));
 setHealth('healthEvents',lastEvent&&Date.now()-lastEvent<120000?'ok':lastEvent?'stale':'off',
  lastEvent?'● '+events.length+' eventos retidos · último há '+dataAge(lastEvent):
  '○ Eventos em tempo real: aguardando');
 setHealth('healthSession','off','Fonte: TikTok + leitura V2J; atividade da rede não confirma venda');
}

function refreshTikTokSignals(data){
 const root=$('tiktokSignals');if(!root)return;
 const signals=data.sinaisTikTok||{};
 root.replaceChildren();
 const labels=[['pin','📌 Produto fixado'],['coupon','🎟️ Cupons'],
  ['trends','📈 Tendências'],['governance','🛡️ Segurança'],['relation','👥 Relacionamento']];
 for(const [key,name] of labels){
  const item=signals[key],chip=document.createElement('span');
  const received=item&&Number(item.at)>0;
  const recent=received&&Date.now()-Number(item.at)<120000;
  chip.className=recent?'ok':received?'warn':'';
  let suffix=received?(recent?'resposta '+dataAge(item.at)+' atrás':'histórico · '+dataAge(item.at)+' atrás'):'sem resposta';
  if(recent&&item.apiOk===false)suffix='resposta com erro de API';
  if(recent&&key==='coupon'&&Number.isInteger(item.linhas))suffix+=' · '+item.linhas+' linhas (disponibilidade não confirmada)';
  if(recent&&key==='trends'&&item.series&&Object.keys(item.series).length)
   suffix+=' · '+Object.keys(item.series).length+' séries';
  if(recent&&key==='pin'&&item.possibleProductId)suffix+=' · ID candidato '+item.possibleProductId;
  if(recent&&key==='governance'&&(item.isWarned===true||item.isTerminated===true)){
   suffix='⚠ Aviso detectado; confira o TikTok';chip.className='warn';
  }
  if(key==='relation'&&recent)suffix+=' · não confirma novo seguidor';
  chip.textContent=name+': '+suffix;
  root.append(chip);
 }
}
const PRODUCT_DISPLAY_MS={produto_visto:4600,carrinho:6200};
const observedProductIds=new Set();
const pendingProductQueue=[];
let productQueueBootstrapped=false,activeProductEvent=null,queueTimer=null;
const productEvent=e=>(e?.tipo==='produto_visto'||e?.tipo==='carrinho')&&
 typeof e?.id==='string'&&Number.isInteger(Number(e.numeroProduto))&&
 Number(e.numeroProduto)>=1&&Number(e.numeroProduto)<=999;
const recentProductEvent=e=>Number(e.recebidoEm)>0&&
 Date.now()-Number(e.recebidoEm)<120000&&Date.now()-Number(e.recebidoEm)>-60000;
function productEventTitle(e,catalog){
 const p=(Array.isArray(catalog)?catalog:[]).find(x=>Number(x.numero)===Number(e.numeroProduto));
 const name=typeof p?.nome==='string'&&p.nome.trim()?p.nome.trim():'Produto da sacolinha';
 return '#'+e.numeroProduto+' · '+name.slice(0,54)+(name.length>54?'…':'');
}
function renderQueueCurrent(){
 const current=$('queueNow');if(!current)return;
 current.replaceChildren();current.className='activity-now';
 if(!activeProductEvent){
  const emoji=document.createElement('span');emoji.className='activity-emoji';emoji.textContent='📦';
  const info=document.createElement('div');info.className='activity-info';
  const heading=document.createElement('div');heading.className='activity-product';heading.textContent='Aguardando novas atividades';
  const hint=document.createElement('div');hint.className='activity-description';hint.textContent='Avisos de visualização e carrinho aparecerão um de cada vez.';
  info.append(heading,hint);current.append(emoji,info);
 }else{
  const e=activeProductEvent,data=snapshot||{};
  const emoji=document.createElement('span');emoji.className='activity-emoji';emoji.textContent=e.tipo==='carrinho'?'🛒':'👀';
  const info=document.createElement('div');info.className='activity-info';
  const heading=document.createElement('div');heading.className='activity-product';
  heading.textContent=productEventTitle(e,data.catalogo);
  const hint=document.createElement('div');hint.className='activity-description';
  hint.textContent=(e.tipo==='carrinho'?'Adicionado ao carrinho':'Alguém está vendo este produto')+
    (e.autor?' · '+e.autor:'')+' · aviso observado às '+(e.hora||'—');
  info.append(heading,hint);current.append(emoji,info);
  current.classList.add(e.tipo==='carrinho'?'cart':'view','active');
 }
 $('queuePending').textContent=activeProductEvent?
  (pendingProductQueue.length?pendingProductQueue.length+' aguardando':'Exibindo agora'):
  (pendingProductQueue.length?pendingProductQueue.length+' aguardando':'Fila vazia');
}
function playNextProductEvent(){
 if(queueTimer){clearTimeout(queueTimer);queueTimer=null}
 activeProductEvent=pendingProductQueue.shift()||null;
 renderQueueCurrent();
 if(activeProductEvent){
  const ms=PRODUCT_DISPLAY_MS[activeProductEvent.tipo]||5000;
  queueTimer=setTimeout(playNextProductEvent,ms);
 }
}
function updateProductActivity(data){
 const catalog=Array.isArray(data.catalogo)?data.catalogo:[];
 const observed=(Array.isArray(data.liveEventos)?data.liveEventos:[])
  .filter(productEvent).sort((a,b)=>(Number(a.recebidoEm)||0)-(Number(b.recebidoEm)||0));
 // Não reproduzir a fila antiga ao abrir/atualizar a página.
 if(!productQueueBootstrapped){
  for(const e of observed)observedProductIds.add(e.id);
  productQueueBootstrapped=true;
 }else{
  for(const e of observed){
   if(observedProductIds.has(e.id))continue;
   observedProductIds.add(e.id);
   if(recentProductEvent(e))pendingProductQueue.push(e);
  }
  // Limite de segurança para avisos em alta frequência. O painel informa a fila pendente.
  if(pendingProductQueue.length>100)pendingProductQueue.splice(0,pendingProductQueue.length-100);
 }
 const counts=new Map();
 for(const e of observed.filter(recentProductEvent)){
  if(e.tipo!=='carrinho')continue;
  const n=Number(e.numeroProduto);
  counts.set(n,(counts.get(n)||0)+1);
 }
 const sorted=[...counts.entries()].sort((a,b)=>b[1]-a[1]||a[0]-b[0]).slice(0,6);
 const summary=$('cartProductList');
 if(summary)summary.textContent=sorted.length?
  sorted.map(([n,count])=>'#'+n+' ('+count+' aviso'+(count===1?'':'s')+')').join(' · '):
  'Nenhum aviso identificado nos últimos 2 minutos';
 if(!activeProductEvent&&pendingProductQueue.length)playNextProductEvent();
 else if(!activeProductEvent)renderQueueCurrent();
 else $('queuePending').textContent=pendingProductQueue.length?pendingProductQueue.length+' aguardando':'Exibindo agora';
}
function messageNode(m){
 const node=document.createElement('div');node.className='message'+(m.tipo==='pedido'?' order':m.tipo==='seguidor'?' follow':'');
 const heading=document.createElement('div'),name=document.createElement('strong'),time=document.createElement('small'),body=document.createElement('p');
 name.textContent=m.autor||'Espectador';time.textContent=m.hora||'';body.textContent=m.texto;
 heading.append(name,time);node.append(heading,body);return node;
}

let selectionSubmitting=false,selectionError=false;
const selectionFeedback=(text,isError=false)=>{
 const el=$('descriptionFeedback');
 el.textContent=text;
 el.classList.toggle('error',isError);
 selectionError=isError;
};
$('descriptionNumber').addEventListener('input',()=>{if(selectionError)selectionFeedback('Digite o número do item e clique em Mostrar produto.');});
$('descriptionSelect').addEventListener('submit',async event=>{
 event.preventDefault();
 if(selectionSubmitting)return;
 const numero=Number($('descriptionNumber').value);
 if(!Number.isInteger(numero)||numero<1||numero>999){
  selectionFeedback('Informe um número de 1 a 999.',true);return;
 }
 selectionSubmitting=true;
 $('descriptionShow').disabled=true;
 selectionFeedback('Selecionando produto #'+numero+' no retorno e no painel…');
 try{
  const response=await fetch('/api/retorno?select=1',{
   method:'PUT',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({numero}),cache:'no-store',signal:AbortSignal.timeout(9000)
  });
  const data=await response.json().catch(()=>({}));
  if(!response.ok||!data.ok)throw Error(data.erro||'Não foi possível selecionar o item.');
  selectionFeedback('✅ Produto #'+numero+' selecionado. O painel e o retorno usam o mesmo item.');
  await poll();
 }catch(error){selectionFeedback('⚠ '+(error?.message||'Falha na seleção.'),true);}
 finally{selectionSubmitting=false;$('descriptionShow').disabled=false;}
});
let previousStorageMode=null;
function show(data){
 if(previousStorageMode!==data.storage){version=null;previousStorageMode=data.storage;}
 snapshot=data;
 $('liveConcurrent').textContent=data.liveMetricas?.espectadoresSimultaneos??'—';
 $('liveWatchAverage').textContent=data.liveMetricas?.duracaoMediaSegundos==null?'—':data.liveMetricas.duracaoMediaSegundos+' s';
 updateOfferCountdown();
 refreshCaptureHealth(data);
 refreshTikTokSignals(data);
 updateProductActivity(data);
 if(Number(data.versao)<=Number(version)&&version!==null&&version!==undefined)return;version=data.versao;
 const list=$('messages');list.replaceChildren();
 const manual=Array.isArray(data.chat)?data.chat:[];
 const live=(Array.isArray(data.liveEventos)?data.liveEventos:[]).filter(e=>e.tipo!=='produto_visto'&&e.tipo!=='carrinho');
 const messages=[...manual.map(m=>({...m,tipo:'manual'})),...live].sort((a,b)=>(Number(a.recebidoEm)||0)-(Number(b.recebidoEm)||0)).slice(-70);
 if(!messages.length){const empty=document.createElement('div');empty.className='empty';empty.textContent='Aguardando comentários e avisos da LIVE…';list.append(empty);}
 else for(const m of messages)list.append(messageNode({...m,autor:m.tipo==='pedido'?'🛒 NOVO PEDIDO':m.tipo==='seguidor'?'👤 NOVO SEGUIDOR':m.autor}));
 list.scrollTop=list.scrollHeight;
 $('chatCount').textContent=live.length?'AUTOMÁTICO · '+live.length+' EVENTOS':'MANUAL · '+manual.length;
 const selected=(data.catalogo||[]).find(item=>item.numero===data.itemAtivo);
 const sameProduct=selected&&data.produto?.link&&selected.link&&data.produto.link.match(/\/view\/product\/(\d+)/)?.[1]===selected.link.match(/\/view\/product\/(\d+)/)?.[1];
 const p=selected?{nome:'#'+selected.numero+' · '+selected.nome,preco:selected.preco,descricao:selected.descricao||(sameProduct?data.produto.descricao:''),cores:selected.cores||[],loja:selected.loja,categoria:selected.categoria,comissao:selected.comissao,taxaComissao:selected.taxaComissao,link:selected.link,imagens:selected.imagens?.length?selected.imagens:(sameProduct&&data.produto?.imagens?.length?data.produto.imagens:(selected.imagem?[selected.imagem]:[])),estoque:selected.estoque,precoOferta:selected.precoOferta,precoOriginal:selected.precoOriginal,ofertaInicio:selected.ofertaInicio,ofertaFim:selected.ofertaFim,atualizadoEm:selected.atualizadoEm}:data.produto||{};
 if(!selectionSubmitting&&document.activeElement!==$('descriptionNumber'))$('descriptionNumber').value=data.itemAtivo||'';
 $('descriptionSelected').textContent=selected?'ITEM #'+selected.numero:'SEM ITEM';
 $('descriptionItem').textContent=selected?'#'+selected.numero+' · '+selected.nome:(p.nome||'Nenhum produto selecionado');
 if(!selectionError&&!selectionSubmitting)selectionFeedback(selected?'Exibindo o item #'+selected.numero+' · seleção compartilhada com o painel V2J.':'Selecione um produto aqui ou pelo painel V2J.');
 const metrics=data.liveMetricas||{};
 const comments=live.filter(e=>e.tipo==='comentario').length;
 const followers=live.filter(e=>e.tipo==='seguidor').length;
 const orders=live.filter(e=>e.tipo==='pedido').length;
 $('liveComments').textContent=live.length?String(comments):'—';
 $('liveEvents').textContent=live.length?(followers+' / '+orders):'—';
 // A data de cada indicador é avaliada em refreshCaptureHealth(), inclusive quando o estado não muda.
 const catalog=Array.isArray(data.catalogo)?data.catalogo:[];
 const index=catalog.findIndex(x=>x.numero===data.itemAtivo);
 $('kpiStock').textContent=p.estoque==null?'—':Number(p.estoque).toLocaleString('pt-BR')+' un.'+(p.estoque===0?' · ESGOTADO':p.estoque<=10?' · BAIXO':'');
 $('kpiCommission').textContent=p.comissao||'—';
 $('kpiTotal').textContent=String(catalog.length);
 $('kpiRemaining').textContent=index<0?'—':String(catalog.filter(x=>x.numero>data.itemAtivo).length);
 $('kpiPrice').textContent=p.preco||'—';
 $('kpiOriginal').textContent=p.precoOriginal||'—';
 $('kpiOffer').textContent=p.precoOferta||'—';
 const rate=Number(p.taxaComissao);
 $('kpiRate').textContent=Number.isFinite(rate)&&rate>0?rate.toLocaleString('pt-BR',{maximumFractionDigits:2})+'%':'—';
 const subtitle=$('productSubtitle');subtitle.replaceChildren();
 const extra=[['🏪 Loja',p.loja],['📂 Categoria',p.categoria],['🧾 Item',selected?'#'+selected.numero:''],['🟢 Origem',selected?.origem==='tiktok'?'TikTok':'Cadastro V2J'],['🔄 Atualizado',p.atualizadoEm?new Date(p.atualizadoEm).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}):'']];
 for(const [label,value] of extra){if(!value)continue;const chip=document.createElement('span');chip.textContent=label+': '+value;subtitle.append(chip);}

 $('name').textContent=p.nome||'Nenhum produto selecionado';
 const colors=$('colorOptions');colors.replaceChildren();
 for(const color of (Array.isArray(p.cores)?p.cores:[])){const chip=document.createElement('span');chip.textContent=color;colors.append(chip);}
 colors.hidden=!colors.children.length;
 $('desc').textContent=p.descricao||'Ainda não há descrição cadastrada para este produto. No painel V2J, edite a descrição ou use “Buscar descrição e fotos”.';
 $('notice').textContent=data.recado||'Nenhum recado no momento.';
 const urls=Array.isArray(p.imagens)?p.imagens.filter(url=>/^https:\/\//i.test(url)):[];
 $('productImages').hidden=!urls.length;
 $('thumbs').replaceChildren();
 if(urls.length){
  $('mainImage').src=urls[0];
  for(const [i,url] of urls.entries()){
   const image=document.createElement('img');image.src=url;image.alt='Foto '+(i+1);image.loading='lazy';image.className=i?'':'selected';
   image.addEventListener('click',()=>{$('mainImage').src=url;for(const node of $('thumbs').children)node.classList.remove('selected');image.classList.add('selected');});
   $('thumbs').append(image);
  }
 }else $('mainImage').removeAttribute('src');
}
async function poll(){
 try{const response=await fetch('/api/retorno?central=1',{cache:'no-store'});if(!response.ok)throw Error('HTTP '+response.status);const data=await response.json();show(data);$('status').textContent=data.storage==='vercel-contingencia'?'⚠ Retorno temporário · Neon indisponível':'● Retorno conectado · valores antigos sinalizados';}
 catch(e){$('status').textContent='⚠ Sem conexão';console.warn(e);}
}
poll();setInterval(()=>{if(!document.hidden)poll();},8000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll();});


// Exportação local: sem enviar registros para serviços terceiros.
const reportDate=()=>new Date().toISOString().replace(/[:.]/g,'-').slice(0,19);
function exportDownload(name,content,type){
 const url=URL.createObjectURL(new Blob([content],{type}));
 const a=document.createElement('a');a.href=url;a.download=name;a.click();
 setTimeout(()=>URL.revokeObjectURL(url),15000);
}
function safeCell(v){
 const text=v==null?'':String(v);
 const safe=/^[=+@\-\t\r]/.test(text)?"'"+text:text;
 return '"'+safe.replace(/"/g,'""')+'"';
}
const makeCsv=rows=>'\uFEFF'+rows.map(row=>row.map(safeCell).join(';')).join('\r\n');
function ready(){if(snapshot){const m=snapshot.liveMetricas||{};const has=Object.entries(m).some(([k,v])=>k!=='atualizadoEm'&&v!==null&&v!==undefined&&v!=='')||(snapshot.catalogo||[]).length||(snapshot.liveEventos||[]).length;if(!has)return confirm('Nenhuma métrica, produto ou evento recebido pelo servidor. Exportar relatório vazio mesmo assim? A extensão 0.8.29 também oferece exportação local.');return true;}alert('Aguarde a conexão com a Central antes de exportar.');return false;}
$('exportSummary').onclick=()=>{
 if(!ready())return;
 const m=snapshot.liveMetricas||{},events=snapshot.liveEventos||[];
 const fields=[
  ['Data da exportação',new Date().toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})],['Sessão TikTok',snapshot.liveSessaoId||'Não identificada'],['Novos seguidores (contador)',m.seguidoresNovos],
  ['Atualização das métricas',m.atualizadoEm?new Date(m.atualizadoEm).toLocaleString('pt-BR'):''],
  ['Valor vendido (GMV)',m.gmv||''],['Vendas / pedidos',m.vendas],
  ['Adições ao carrinho',m.carrinhos],['Curtidas',m.curtidas],
  ['Compartilhamentos',m.compartilhamentos],['Cliques nos produtos',m.cliques],
  ['Visualizações (watch_pv)',m.visualizacoes],
  ['Exibições técnicas (client_show_cnt)',m.exibicoesRegistradas],
  ['Métricas recentes (até 120s)',Number(m.atualizadoEm)>0&&Date.now()-Number(m.atualizadoEm)<=METRIC_FRESH_MS?'sim':'não'],
  ['Comentários capturados (recentes)',events.filter(e=>e.tipo==='comentario').length],
  ['Seguidores capturados (recentes)',events.filter(e=>e.tipo==='seguidor').length],
  ['Pedidos capturados (recentes)',events.filter(e=>e.tipo==='pedido').length],
  ['Avisos de produto visto (eventos retidos)',events.filter(e=>e.tipo==='produto_visto').length],
  ['Avisos de adição ao carrinho (eventos retidos)',events.filter(e=>e.tipo==='carrinho').length],
  ['Itens na sacolinha',(snapshot.catalogo||[]).length],['Item ativo',snapshot.itemAtivo]
 ];
 exportDownload('v2j-resumo-live-'+reportDate()+'.csv',makeCsv([['Indicador','Valor'],...fields]),'text/csv;charset=utf-8');
};
$('exportProducts').onclick=()=>{
 if(!ready())return;
 const header=['Número','Produto','Preço atual','Preço original','Preço de oferta','Estoque','Comissão estimada','Taxa de comissão (%)','Loja','Categoria','Cores','Descrição','Link','Atualizado em'];
 const rows=(snapshot.catalogo||[]).map(p=>[
  p.numero,p.nome,p.preco,p.precoOriginal,p.precoOferta,p.estoque,p.comissao,
  Number(p.taxaComissao)>0?Number(p.taxaComissao).toFixed(2):'',
  p.loja,p.categoria,(p.cores||[]).join(', '),p.descricao,p.link,
  p.atualizadoEm?new Date(p.atualizadoEm).toLocaleString('pt-BR'):''
 ]);
 exportDownload('v2j-produtos-live-'+reportDate()+'.csv',makeCsv([header,...rows]),'text/csv;charset=utf-8');
};
$('exportFull').onclick=()=>{
 if(!ready())return;
 const data={exportadoEm:new Date().toISOString(),tipo:'Retrato atual da Central V2J — não é histórico de toda a LIVE',
  observacao:'Avisos de produto visto e de carrinho não comprovam compra. A fila é exibida individualmente e contém somente eventos novos após abrir o retorno. Eventos são apenas os recentes retidos pelo V2J.',
  sessaoId:snapshot.liveSessaoId||null,metricas:snapshot.liveMetricas||{},sinaisDaRedeTikTok:snapshot.sinaisTikTok||{},itemAtivo:snapshot.itemAtivo,
  produtos:snapshot.catalogo||[],eventosRecentes:snapshot.liveEventos||[],chatManual:snapshot.chat||[]};
 exportDownload('v2j-relatorio-live-'+reportDate()+'.json',JSON.stringify(data,null,2),'application/json;charset=utf-8');
};

function updateOfferCountdown(){const el=$('offerCountdown');if(!el)return;const p=(snapshot?.catalogo||[]).find(x=>x.numero===snapshot?.itemAtivo);const parse=v=>{if(!v)return 0;const n=Number(v);return Number.isFinite(n)?(n<1e12?n*1000:n):Date.parse(v)||0};const end=parse(p?.ofertaFim),start=parse(p?.ofertaInicio),now=Date.now();if(!p?.precoOferta||!end){el.textContent='';return;}const rem=(start>now?start:end)-now;if(rem<=0){el.textContent='Oferta encerrada — confirme o preço';return;}const sec=Math.ceil(rem/1000);el.textContent=(start>now?'Começa em ':'Termina em ')+Math.floor(sec/3600)+'h '+String(Math.floor(sec/60)%60).padStart(2,'0')+'m '+String(sec%60).padStart(2,'0')+'s';}
setInterval(updateOfferCountdown,1000);
