"""Author the two element materials. Run with UnrealEditor-Cmd -run=pythonscript.
Base colour = vertex colour (state colours come from the renderer), opacity mask = dithered vertex alpha
(0 hidden, ~0.16 ghost, 1 solid)."""
import unreal
tools = unreal.AssetToolsHelpers.get_asset_tools()
mel = unreal.MaterialEditingLibrary
lib = unreal.EditorAssetLibrary

def make(name, metallic, rough, spec):
    path = f'/Game/Sitecast/{name}'
    if lib.does_asset_exist(path):
        lib.delete_asset(path)
    m = tools.create_asset(name, '/Game/Sitecast', unreal.Material, unreal.MaterialFactoryNew())
    m.set_editor_property('blend_mode', unreal.BlendMode.BLEND_MASKED)
    m.set_editor_property('opacity_mask_clip_value', 0.5)
    vc = mel.create_material_expression(m, unreal.MaterialExpressionVertexColor, -700, 0)
    ok_rgb = mel.connect_material_property(vc, '', unreal.MaterialProperty.MP_BASE_COLOR)
    unreal.log(f'base colour connected: {ok_rgb}')
    dither = mel.create_material_expression(m, unreal.MaterialExpressionMaterialFunctionCall, -350, 300)
    fn = unreal.load_asset('/Engine/Functions/Engine_MaterialFunctions02/Utility/DitherTemporalAA.DitherTemporalAA')
    unreal.log(f'dither function: {fn}')
    dither.set_editor_property('material_function', fn)
    ok = False
    for pin in ('Alpha Threshold', 'AlphaThreshold', 'Alpha'):
        ok = mel.connect_material_expressions(vc, 'A', dither, pin)
        if ok: break
    unreal.log(f'dither pin connected: {ok}')
    mel.connect_material_property(dither, '', unreal.MaterialProperty.MP_OPACITY_MASK)
    for prop, val, y in ((unreal.MaterialProperty.MP_METALLIC, metallic, 500), (unreal.MaterialProperty.MP_ROUGHNESS, rough, 600), (unreal.MaterialProperty.MP_SPECULAR, spec, 700)):
        c = mel.create_material_expression(m, unreal.MaterialExpressionConstant, -350, y)
        c.set_editor_property('r', val)
        mel.connect_material_property(c, '', prop)
    mel.recompile_material(m)
    lib.save_asset(path)
    unreal.log(f'made {path}')

make('M_Matte', 0.0, 0.78, 0.45)
make('M_Metal', 0.3, 0.45, 0.5)


def make_site():
    """Opaque material for the site environment: base colour from per-instance custom data 0..2 (linear RGB)."""
    name = 'M_Site'
    path = f'/Game/Sitecast/{name}'
    if lib.does_asset_exist(path):
        lib.delete_asset(path)
    m = tools.create_asset(name, '/Game/Sitecast', unreal.Material, unreal.MaterialFactoryNew())
    m.set_editor_property('used_with_instanced_static_meshes', True)
    cd = mel.create_material_expression(m, unreal.MaterialExpressionPerInstanceCustomData3Vector, -500, 0)
    cd.set_editor_property('data_index', 0)
    unreal.log(f'site colour connected: {mel.connect_material_property(cd, "", unreal.MaterialProperty.MP_BASE_COLOR)}')
    for prop, val, y in ((unreal.MaterialProperty.MP_ROUGHNESS, 0.82, 300), (unreal.MaterialProperty.MP_SPECULAR, 0.35, 400)):
        c = mel.create_material_expression(m, unreal.MaterialExpressionConstant, -350, y)
        c.set_editor_property('r', val)
        mel.connect_material_property(c, '', prop)
    mel.recompile_material(m)
    lib.save_asset(path)
    unreal.log(f'made {path}')

make_site()
