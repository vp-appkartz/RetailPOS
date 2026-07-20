import re

files = [
    'frontend-nextjs/src/app/inventory/items/new/page.tsx',
    'frontend-nextjs/src/app/inventory/items/[id]/page.tsx'
]

for file_path in files:
    with open(file_path, 'r') as f:
        content = f.read()

    # Extract the activeTab === 'general' block
    start_str = "{activeTab === 'general' && ("
    end_str = "{activeTab === 'inventory' && ("
    
    start_idx = content.find(start_str)
    end_idx = content.find(end_str)
    
    if start_idx == -1 or end_idx == -1:
        print(f"Could not find general tab block in {file_path}")
        continue
        
    general_block = content[start_idx:end_idx]
    
    # Let's reconstruct the Left Column
    left_col_start = "              {/* Left Column */}\n              <div className=\"space-y-8\">"
    
    # We will just replace the entire <div className="space-y-6"> inside Left Column
    # and <div className="space-y-6"> inside Right Column with our structured version.
    # Wait, in the current file, left column is:
    # {/* Left Column */}
    # <div className="space-y-6">
    # ...
    # <section>
    #   <h3 className="text-lg font-bold text-slate-800 mb-4 border-b border-slate-100 pb-2">Branch Controls</h3>
    #   ...
    # </section>
    # </div>
    
    # We can just extract the individual input divs using regex or simply by replacing the known wrappers.
    # It's safer to just do a precise string replacement.
    
    # 1. Left Column wrappers
    left_basic_info = """                <section>
                  <h3 className="text-lg font-bold text-slate-800 mb-4 border-b border-slate-100 pb-2">Basic Information</h3>
                  <div className="space-y-6">"""
    
    left_classification = """                  </div>
                </section>

                <section>
                  <h3 className="text-lg font-bold text-slate-800 mb-4 border-b border-slate-100 pb-2">Classification</h3>
                  <div className="space-y-6">"""
    
    # Find {/* Left Column */} \n <div className="space-y-6">
    general_block = re.sub(
        r'\{\/\* Left Column \*\/\}\s*<div className="space-y-6">',
        f'{{/* Left Column */}}\n              <div className="space-y-8">\n{left_basic_info}',
        general_block
    )
    
    # Find the div containing Item Type
    general_block = general_block.replace(
        '<div>\n                  <label className="block text-sm font-semibold text-slate-700 mb-2">Item Type',
        f'{left_classification}\n                    <div>\n                  <label className="block text-sm font-semibold text-slate-700 mb-2">Item Type'
    )
    
    # Branch Controls is already a section, so we just need to close the Classification section before it.
    general_block = general_block.replace(
        '<section>\n                  <h3 className="text-lg font-bold text-slate-800 mb-4 border-b border-slate-100 pb-2">Branch Controls</h3>',
        f'                  </div>\n                </section>\n\n                <section>\n                  <h3 className="text-lg font-bold text-slate-800 mb-4 border-b border-slate-100 pb-2">Branch Controls</h3>'
    )

    # 2. Right Column wrappers
    right_identifiers = """                <section>
                  <h3 className="text-lg font-bold text-slate-800 mb-4 border-b border-slate-100 pb-2">Identifiers & Tracking</h3>
                  <div className="space-y-6">"""
                  
    right_search = """                  </div>
                </section>

                <section>
                  <h3 className="text-lg font-bold text-slate-800 mb-4 border-b border-slate-100 pb-2">Search & Discovery</h3>
                  <div className="space-y-6">"""
                  
    # Find {/* Right Column */} \n <div className="space-y-6">
    general_block = re.sub(
        r'\{\/\* Right Column \*\/\}\s*<div className="space-y-6">',
        f'{{/* Right Column */}}\n              <div className="space-y-8">\n{right_identifiers}',
        general_block
    )
    
    # Find Search Keywords
    general_block = general_block.replace(
        '<div>\n                  <label className="block text-sm font-semibold text-slate-700 mb-2">Search Keywords</label>',
        f'{right_search}\n                    <div>\n                  <label className="block text-sm font-semibold text-slate-700 mb-2">Search Keywords</label>'
    )
    
    # Logistics & Warehousing is already a section. Close Search & Discovery before it.
    general_block = general_block.replace(
        '<section>\n                  <h3 className="text-lg font-bold text-slate-800 mb-4 border-b border-slate-100 pb-2">Logistics & Warehousing</h3>',
        f'                  </div>\n                </section>\n\n                <section>\n                  <h3 className="text-lg font-bold text-slate-800 mb-4 border-b border-slate-100 pb-2">Logistics & Warehousing</h3>'
    )

    new_content = content[:start_idx] + general_block + content[end_idx:]
    
    with open(file_path, 'w') as f:
        f.write(new_content)
    print(f"Updated {file_path}")

