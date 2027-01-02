# Lägger ansiktets former på den riggade ytan.
# Speglad ur games (motor/bygge/grundperson/montera.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import hashlib

import numpy as np


def get_body(doc, base):
    _, ref, _ = base.parts[0]
    indices = base.accessor(ref['indices'])
    for ni, prim, _ in doc.parts:
        if not np.array_equal(doc.accessor(prim['indices']),indices):
            continue
        if all(np.array_equal(doc.accessor(prim['attributes'][name]),base.accessor(accessor))
               for name,accessor in ref['attributes'].items()):
            return ni,prim
    raise ValueError(f'Base geometry, topology or UV differ in {doc.path}')


def base_image(doc, prim):
    material = doc.doc['materials'][prim['material']]
    idx = material['pbrMetallicRoughness']['baseColorTexture']['index']
    return doc.doc['images'][doc.doc['textures'][idx]['source']]


def image_bytes(doc, img):
    view = doc.doc['bufferViews'][img['bufferView']]
    offset = view.get('byteOffset',0)
    return bytes(doc.binary[offset:offset+view['byteLength']])


def replace_image(doc, prim, photo, photoprim):
    src, dst = base_image(photo,photoprim), base_image(doc,prim)
    blob=image_bytes(photo,src)
    if blob==image_bytes(doc,dst):
        raise ValueError('Source photograph did not change the base color material')
    views=doc.doc['bufferViews']
    index=dst['bufferView']
    if sum(im.get('bufferView')==index for im in doc.doc['images'])!=1:
        raise ValueError('Base color unexpectedly shares embedded storage')
    view=views[index]
    start=view.get('byteOffset',0)
    old_end=start+view['byteLength']
    for i,v in enumerate(views):
        off=v.get('byteOffset',0)
        if i!=index and off<old_end and off+v['byteLength']>start:
            raise ValueError('Overlapping original buffer views')
    padding=(view['byteLength']-len(blob))%4
    change=len(blob)+padding-view['byteLength']
    doc.binary[start:old_end]=blob+bytes(padding)
    for i,v in enumerate(views):
        if i!=index and v.get('byteOffset',0)>=old_end: v['byteOffset']+=change
    view['byteLength']=len(blob);dst['mimeType']=src['mimeType']
    return hashlib.sha256(blob).hexdigest()


def copy_accessor(dst, src, idx):
    a=src.doc['accessors'][idx]
    if 'sparse' in a:
        raise ValueError('Expected dense facial samples, got sparse accessor')
    new=dst.add(src.accessor(idx),a['componentType'],a['type'])
    for key in ('min','max','normalized'):
        if key in a: dst.doc['accessors'][new][key]=a[key]
    return new


def add_face(doc, node_id, prim, face, face_id, faceprim):
    source_node=face.doc['nodes'][face_id]
    src=face.doc['meshes'][source_node['mesh']]
    dst=doc.doc['meshes'][doc.doc['nodes'][node_id]['mesh']]
    if 'targets' in prim or doc.doc['nodes'][node_id].get('weights'):
        raise ValueError('Destination already has facial controls')
    targets=faceprim['targets']
    prim['targets']=[{key:copy_accessor(doc,face,index) for key,index in target.items()} for target in targets]
    dst['weights']=src.get('weights',[0.0]*len(targets))
    if 'targetNames' in src.get('extras',{}):
        dst.setdefault('extras',{})['targetNames']=src['extras']['targetNames']
    if 'weights' in source_node:
        doc.doc['nodes'][node_id]['weights']=source_node['weights']
    separate=doc.doc.setdefault('animations',[])
    facial=[]
    for sa in face.doc.get('animations',[]):
        anim=dict(name=sa.get('name','Blinkprov'),samplers=[],channels=[])
        for ch in sa['channels']:
            if ch['target']!={'node':face_id,'path':'weights'}: continue
            sp=sa['samplers'][ch['sampler']]
            anim['channels'].append(dict(sampler=len(anim['samplers']),target=dict(node=node_id,path='weights')))
            anim['samplers'].append(dict(input=copy_accessor(doc,face,sp['input']),
                                         output=copy_accessor(doc,face,sp['output']),interpolation=sp.get('interpolation','LINEAR')))
        if anim['channels']:
            separate.append(anim)
            facial.append(anim['name'])
    if not facial:
        raise ValueError('No separately playable facial clip')
    return facial
