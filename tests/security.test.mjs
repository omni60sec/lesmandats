import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Run the real rendering helpers without mounting a page or making network calls.
const lines=fs.readFileSync(new URL('../web/app.js',import.meta.url),'utf8').split('\n');
const helpers=lines.filter(line=>['const esc=','function card(','function safeURL(','function outLink('].some(prefix=>line.startsWith(prefix))).join('\n');
function renderer(citations={}){
 const sandbox={URL,citations,favorites:new Set(),compare:new Set(),ic:()=>'',status:()=>'',badge:()=>''};
 vm.createContext(sandbox);vm.runInContext(helpers,sandbox);return sandbox;
}
const measure={'ID mesure':'M-001',Mesure:'Une mesure',Thématique:'Santé'};
const marker='<mark data-audit="neutral">Texte & repère</mark>';

test('A CSV source-count field cannot inject HTML into a measure without linked citations',()=>{
 const html=renderer().card({...measure,'Documents cités':marker});
 assert.doesNotMatch(html,/<mark\b/);
 assert.ok(html.includes('&lt;mark data-audit=&quot;neutral&quot;&gt;Texte &amp; repère&lt;/mark&gt;'));
});

test('Visible card fields remain escaped in text and attribute contexts',()=>{
 const html=renderer().card({...measure,Mesure:marker,Thématique:marker,'Sous-thème':marker,'Documents cités':marker});
 assert.doesNotMatch(html,/<mark\b/);
 assert.doesNotMatch(html,/title="<mark/);
 assert.ok(html.includes('title="&lt;mark data-audit=&quot;neutral&quot;'));
});

test('Normal source counts and distinct citation counts retain their display priority',()=>{
 assert.match(renderer().card({...measure,'Documents cités':'3'}),/>3 sources/);
 const app=renderer({'M-001':[{'ID source':'SRC-001'},{'ID source':'SRC-001'},{'ID source':'SRC-002'}]});
 const html=app.card({...measure,'Documents cités':marker});
 assert.match(html,/>2 sources/);assert.doesNotMatch(html,/data-audit/);
 assert.match(renderer().card(measure),/>0 source/);
});

test('Source links reject executable URL schemes and isolate the opened page',()=>{
 const app=renderer();
 for(const url of ['javascript:void(0)','data:text/plain,neutral','file:///neutral','vbscript:neutral'])assert.equal(app.outLink(url,'Source'),'');
 const html=app.outLink('https://example.org/document?repere=1&partie=2',marker);
 assert.ok(html.includes('href="https://example.org/document?repere=1&amp;partie=2"'));
 assert.ok(html.includes('rel="noopener noreferrer"'));assert.doesNotMatch(html,/<mark\b/);
});
