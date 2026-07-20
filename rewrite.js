const fs = require('fs');
const path = 'frontend-nextjs/src/app/inventory/items/new/page.tsx';
let content = fs.readFileSync(path, 'utf8');

content = content.replace('max-w-5xl mx-auto', 'max-w-7xl mx-auto');

content = content.replace(/<button[^>]*onClick=\{\(\) => setActiveTab\('branches'\)\}[^>]*>[\s\S]*?<\/button>/, '');
content = content.replace(/<button[^>]*onClick=\{\(\) => setActiveTab\('arap'\)\}[^>]*>[\s\S]*?<\/button>/, '');
content = content.replace(/<button[^>]*onClick=\{\(\) => setActiveTab\('migration'\)\}[^>]*>[\s\S]*?<\/button>/, '');

const startBranch = content.indexOf("{activeTab === 'branches' && (");
const endBranch = content.indexOf("{activeTab === 'arap' && (");
const startArap = content.indexOf("{activeTab === 'arap' && (");
const endArap = content.indexOf("{activeTab === 'migration' && (");
const startMig = content.indexOf("{activeTab === 'migration' && (");
const endMig = content.lastIndexOf("</form>");

const branchText = content.substring(startBranch, endBranch);
const arapText = content.substring(startArap, endArap);
const migText = content.substring(startMig, endMig);

const branchControlsMatch = branchText.match(/<section>[\s\S]*?Branch Controls<\/h3>[\s\S]*?<\/section>/);
const logisticsMatch = branchText.match(/<section>[\s\S]*?Logistics & Warehousing<\/h3>[\s\S]*?<\/section>/);
const arMatch = arapText.match(/<section>[\s\S]*?Accounts Receivable \(AR\) Workflow<\/h3>[\s\S]*?<\/section>/);
const apMatch = arapText.match(/<section>[\s\S]*?Accounts Payable \(AP\) Workflow<\/h3>[\s\S]*?<\/section>/);

if (!branchControlsMatch || !logisticsMatch || !arMatch || !apMatch) {
    console.log("Could not find sections");
    process.exit(1);
}

// Remove blocks
content = content.replace(branchText, '');
content = content.replace(arapText, '');
content = content.replace(migText, '');

const brandSection = `<div>
                  <label className="block text-sm font-semibold text-slate-700 mb-2">Brand</label>
                  <SearchableSelect
                    type="generic"
                    options={brands}
                    value={formData.brand_id}
                    onChange={val => setFormData({...formData, brand_id: val})}
                  />
                </div>`;
content = content.replace(brandSection, brandSection + '\n\n                ' + branchControlsMatch[0]);

const tagsSection = `<div>
                  <label className="block text-sm font-semibold text-slate-700 mb-2">Tags</label>
                  <input 
                    value={formData.tags} 
                    onChange={e => setFormData({...formData, tags: e.target.value})} 
                    className="w-full form-input text-sm h-11 px-3 bg-slate-50 border-0 rounded-xl focus:ring-2 focus:ring-primary/20 text-slate-800" 
                    placeholder="E.g., summer, sale (comma separated)" 
                  />
                </div>`;
content = content.replace(tagsSection, tagsSection + '\n\n                ' + logisticsMatch[0]);

const purchasingLeftColEnd = `<div>
                      <label className="block text-sm font-semibold text-slate-700 mb-2">Vendor Lead Time (Days)</label>
                      <input value={formData.vendor_lead_time_days} onChange={e => setFormData({...formData, vendor_lead_time_days: parseInt(e.target.value, 10) || 0})} type="number" className="w-full form-input text-sm h-11 px-3 bg-slate-50 border-0 rounded-xl focus:ring-2 focus:ring-primary/20 text-slate-800" />
                    </div>
                  </div>
                </section>`;
content = content.replace(purchasingLeftColEnd, purchasingLeftColEnd + '\n\n                ' + apMatch[0]);

const posLeftColEnd = `                    <label className="flex items-center justify-between p-3 bg-slate-50 rounded-xl cursor-pointer">
                      <span className="text-sm font-semibold text-slate-700">Refund Allowed</span>
                      <div className="relative">
                        <input type="checkbox" className="sr-only" checked={formData.refund_allowed} onChange={() => toggle('refund_allowed')} />
                        <div className=\`block w-10 h-6 rounded-full transition-colors \${formData.refund_allowed ? 'bg-primary' : 'bg-slate-300'}\`></div>
                        <div className=\`absolute left-1 top-1 bg-white w-4 h-4 rounded-full transition-transform \${formData.refund_allowed ? 'translate-x-4' : ''}\`></div>
                      </div>
                    </label>
                  </div>
                </section>`;
content = content.replace(posLeftColEnd, posLeftColEnd + '\n\n                ' + arMatch[0]);

fs.writeFileSync(path, content);
console.log("Rewrote new/page.tsx");
