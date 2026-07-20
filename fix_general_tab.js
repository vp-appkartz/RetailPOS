const fs = require('fs');

const generalTabHtml = `        {activeTab === 'general' && (
          <div className="bg-white rounded-xl shadow-sm p-8">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-12">
              
              {/* Left Column */}
              <div className="space-y-8">
                
                <section>
                  <h3 className="text-lg font-bold text-slate-800 mb-4 border-b border-slate-100 pb-2">Basic Information</h3>
                  <div className="space-y-6">
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-2">Item Name <span className="text-error">*</span></label>
                      <input 
                        value={formData.name} 
                        onChange={e => setFormData({...formData, name: e.target.value})} 
                        required 
                        className="w-full form-input text-sm h-11 px-3 bg-slate-50 border-0 rounded-xl focus:ring-2 focus:ring-primary/20 text-slate-800" 
                        placeholder="E.g., Tusker 350ML" 
                      />
                    </div>
                    
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-semibold text-slate-700 mb-2">Short Name</label>
                        <input 
                          value={formData.short_name} 
                          onChange={e => setFormData({...formData, short_name: e.target.value})} 
                          className="w-full form-input text-sm h-11 px-3 bg-slate-50 border-0 rounded-xl focus:ring-2 focus:ring-primary/20 text-slate-800" 
                          placeholder="Short name" 
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-semibold text-slate-700 mb-2">SKU / Item Code <span className="text-error">*</span></label>
                        <input 
                          value={formData.sku} 
                          onChange={e => setFormData({...formData, sku: e.target.value})} 
                          required 
                          className="w-full form-input text-sm h-11 px-3 bg-slate-50 border-0 rounded-xl focus:ring-2 focus:ring-primary/20 text-slate-800" 
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-2">Description</label>
                      <textarea 
                        value={formData.description} 
                        onChange={e => setFormData({...formData, description: e.target.value})} 
                        rows={2} 
                        className="w-full form-textarea text-sm p-3 bg-slate-50 border-0 rounded-xl resize-none focus:ring-2 focus:ring-primary/20" 
                      />
                    </div>
                  </div>
                </section>

                <section>
                  <h3 className="text-lg font-bold text-slate-800 mb-4 border-b border-slate-100 pb-2">Classification</h3>
                  <div className="space-y-6">
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-2">Item Type <span className="text-error">*</span></label>
                      <SearchableSelect
                        type="generic"
                        options={ITEM_TYPES}
                        value={formData.item_type}
                        onChange={val => {
                          let updates: any = { item_type: val };
                          if (val === 'Stock') {
                            updates.inventory_tracking_enabled = true;
                            updates.pos_enabled = true;
                            updates.purchase_enabled = true;
                            updates.sales_enabled = true;
                          } else if (val === 'Service') {
                            updates.inventory_tracking_enabled = false;
                            updates.pos_enabled = true;
                            updates.purchase_enabled = false;
                            updates.sales_enabled = true;
                          } else if (val === 'Combo') {
                            updates.pos_enabled = true;
                            updates.sales_enabled = true;
                          } else if (val === 'Gift Card') {
                            updates.inventory_tracking_enabled = false;
                            updates.pos_enabled = true;
                            updates.purchase_enabled = false;
                            updates.sales_enabled = true;
                          } else if (val === 'Non-Stock') {
                            updates.inventory_tracking_enabled = false;
                            updates.purchase_enabled = true;
                            updates.sales_enabled = true;
                          }
                          setFormData({...formData, ...updates});
                        }}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-semibold text-slate-700 mb-2">Category <span className="text-error">*</span></label>
                        <SearchableSelect
                          type="generic"
                          options={categories}
                          value={formData.category_id}
                          onChange={val => setFormData({...formData, category_id: val, subcategory_id: ''})}
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-semibold text-slate-700 mb-2">Subcategory</label>
                        <SearchableSelect
                          type="generic"
                          options={filteredSubcategories}
                          value={formData.subcategory_id}
                          onChange={val => setFormData({...formData, subcategory_id: val})}
                          disabled={!formData.category_id}
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-2">Brand</label>
                      <SearchableSelect
                        type="generic"
                        options={brands}
                        value={formData.brand_id}
                        onChange={val => setFormData({...formData, brand_id: val})}
                      />
                    </div>
                  </div>
                </section>

                <section>
                  <h3 className="text-lg font-bold text-slate-800 mb-4 border-b border-slate-100 pb-2">Branch Controls</h3>
                  <div className="space-y-4">
                    <label className="flex items-center justify-between p-3 bg-slate-50 rounded-xl cursor-pointer">
                      <span className="text-sm font-semibold text-slate-700">Available in all Branches</span>
                      <div className="relative">
                        <input type="checkbox" className="sr-only" checked={formData.available_in_all_branches} onChange={() => toggle('available_in_all_branches')} />
                        <div className={\`block w-10 h-6 rounded-full transition-colors \${formData.available_in_all_branches ? 'bg-primary' : 'bg-slate-300'}\`}></div>
                        <div className={\`absolute left-1 top-1 bg-white w-4 h-4 rounded-full transition-transform \${formData.available_in_all_branches ? 'translate-x-4' : ''}\`}></div>
                      </div>
                    </label>
                    <label className="flex items-center justify-between p-3 bg-slate-50 rounded-xl cursor-pointer">
                      <span className="text-sm font-semibold text-slate-700">Enable Branch-wise Pricing</span>
                      <div className="relative">
                        <input type="checkbox" className="sr-only" checked={formData.branch_pricing_enabled} onChange={() => toggle('branch_pricing_enabled')} />
                        <div className={\`block w-10 h-6 rounded-full transition-colors \${formData.branch_pricing_enabled ? 'bg-primary' : 'bg-slate-300'}\`}></div>
                        <div className={\`absolute left-1 top-1 bg-white w-4 h-4 rounded-full transition-transform \${formData.branch_pricing_enabled ? 'translate-x-4' : ''}\`}></div>
                      </div>
                    </label>
                    <label className="flex items-center justify-between p-3 bg-slate-50 rounded-xl cursor-pointer">
                      <span className="text-sm font-semibold text-slate-700">Enable Branch-wise Reorder Level</span>
                      <div className="relative">
                        <input type="checkbox" className="sr-only" checked={formData.branch_reorder_level_enabled} onChange={() => toggle('branch_reorder_level_enabled')} />
                        <div className={\`block w-10 h-6 rounded-full transition-colors \${formData.branch_reorder_level_enabled ? 'bg-primary' : 'bg-slate-300'}\`}></div>
                        <div className={\`absolute left-1 top-1 bg-white w-4 h-4 rounded-full transition-transform \${formData.branch_reorder_level_enabled ? 'translate-x-4' : ''}\`}></div>
                      </div>
                    </label>
                  </div>
                </section>
              </div>

              {/* Right Column */}
              <div className="space-y-8">
                
                <section>
                  <h3 className="text-lg font-bold text-slate-800 mb-4 border-b border-slate-100 pb-2">Identifiers & Tracking</h3>
                  <div className="space-y-6">
                    <div className="bg-slate-50 p-5 rounded-2xl border border-slate-100">
                      <div className="flex items-center justify-between mb-4">
                        <h3 className="font-bold text-slate-800 text-sm">Barcodes Mapping</h3>
                        <button type="button" onClick={() => setShowBarcodeModal(true)} className="text-xs font-bold text-primary hover:text-primary/80 flex items-center gap-1">
                          <span className="material-symbols-outlined text-[16px]">add</span> Add
                        </button>
                      </div>
                      
                      {formData.barcodes.length === 0 ? (
                        <p className="text-sm text-slate-500 italic">No barcodes added.</p>
                      ) : (
                        <div className="space-y-2">
                          {formData.barcodes.map((bc, idx) => {
                            const uom = uoms.find(u => u.id === bc.uom_id);
                            return (
                              <div key={idx} className="flex items-center justify-between bg-white px-3 py-2 rounded-lg border border-slate-200">
                                <div className="flex flex-col">
                                  <span className="text-sm font-semibold text-slate-800">{bc.barcode}</span>
                                  <span className="text-xs text-slate-500">{uom?.name || uom?.short_name || 'Unknown Unit'}</span>
                                </div>
                                <button type="button" onClick={() => removeBarcode(idx)} className="text-slate-400 hover:text-error transition-colors">
                                  <span className="material-symbols-outlined text-sm">close</span>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-semibold text-slate-700 mb-2">Base Unit (UOM)</label>
                        <SearchableSelect
                          type="generic"
                          options={uoms}
                          value={formData.uom_id}
                          onChange={val => setFormData({...formData, uom_id: val})}
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-semibold text-slate-700 mb-2">QR Code</label>
                        <input 
                          value={formData.qr_code} 
                          onChange={e => setFormData({...formData, qr_code: e.target.value})} 
                          className="w-full form-input text-sm h-11 px-3 bg-slate-50 border-0 rounded-xl focus:ring-2 focus:ring-primary/20 text-slate-800" 
                        />
                      </div>
                    </div>
                  </div>
                </section>

                <section>
                  <h3 className="text-lg font-bold text-slate-800 mb-4 border-b border-slate-100 pb-2">Search & Discovery</h3>
                  <div className="space-y-6">
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-2">Search Keywords</label>
                      <input 
                        value={formData.search_keywords} 
                        onChange={e => setFormData({...formData, search_keywords: e.target.value})} 
                        className="w-full form-input text-sm h-11 px-3 bg-slate-50 border-0 rounded-xl focus:ring-2 focus:ring-primary/20 text-slate-800" 
                        placeholder="Comma separated" 
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-2">Tags</label>
                      <input 
                        value={formData.tags} 
                        onChange={e => setFormData({...formData, tags: e.target.value})} 
                        className="w-full form-input text-sm h-11 px-3 bg-slate-50 border-0 rounded-xl focus:ring-2 focus:ring-primary/20 text-slate-800" 
                        placeholder="E.g., summer, sale (comma separated)" 
                      />
                    </div>
                  </div>
                </section>

                <section>
                  <h3 className="text-lg font-bold text-slate-800 mb-4 border-b border-slate-100 pb-2">Logistics & Warehousing</h3>
                  <div className="space-y-4">
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-2">Warehouse Assignment</label>
                      <SearchableSelect 
                        type="generic" 
                        options={warehouses} 
                        value={formData.warehouse_assignment_id} 
                        onChange={val => setFormData({...formData, warehouse_assignment_id: val})} 
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-2">Default Dispatch Warehouse</label>
                      <SearchableSelect 
                        type="generic" 
                        options={warehouses} 
                        value={formData.default_dispatch_warehouse_id} 
                        onChange={val => setFormData({...formData, default_dispatch_warehouse_id: val})} 
                      />
                    </div>
                    <label className="flex items-center justify-between p-3 bg-slate-50 rounded-xl cursor-pointer">
                      <span className="text-sm font-semibold text-slate-700">Transferable Item</span>
                      <div className="relative">
                        <input type="checkbox" className="sr-only" checked={formData.transferable_item} onChange={() => toggle('transferable_item')} />
                        <div className={\`block w-10 h-6 rounded-full transition-colors \${formData.transferable_item ? 'bg-primary' : 'bg-slate-300'}\`}></div>
                        <div className={\`absolute left-1 top-1 bg-white w-4 h-4 rounded-full transition-transform \${formData.transferable_item ? 'translate-x-4' : ''}\`}></div>
                      </div>
                    </label>
                    {formData.transferable_item && (
                      <div>
                        <label className="block text-sm font-semibold text-slate-700 mb-2">Transfer Cost ($)</label>
                        <input value={formData.transfer_cost} onChange={e => setFormData({...formData, transfer_cost: parseFloat(e.target.value) || 0})} type="number" step="0.01" className="w-full form-input text-sm h-11 px-3 bg-slate-50 border-0 rounded-xl focus:ring-2 focus:ring-primary/20 text-slate-800" placeholder="0.00" />
                      </div>
                    )}
                  </div>
                </section>
              </div>
            </div>
          </div>
        )}`;

function replaceTab(filePath) {
    let content = fs.readFileSync(filePath, 'utf8');
    const startStr = "{activeTab === 'general' && (";
    const endStr = "{activeTab === 'inventory' && (";
    const startIdx = content.indexOf(startStr);
    const endIdx = content.indexOf(endStr);
    
    if (startIdx === -1 || endIdx === -1) {
        console.error("Could not find block in " + filePath);
        return;
    }
    
    content = content.substring(0, startIdx) + generalTabHtml + '\n\n        ' + content.substring(endIdx);
    fs.writeFileSync(filePath, content);
    console.log("Fixed " + filePath);
}

replaceTab('frontend-nextjs/src/app/inventory/items/new/page.tsx');
replaceTab('frontend-nextjs/src/app/inventory/items/[id]/page.tsx');
