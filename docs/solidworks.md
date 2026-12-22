# SOLIDWORKS and 3DEXPERIENCE integration plan

## Working path today

Run RigForge in a browser. The offline edition embeds the CAD kernel. The hosted edition loads it on the first STEP operation. No SOLIDWORKS installation or account is involved in building, posing or exporting a RigForge assembly.

Exchange geometry through STEP AP242 with millimetres, Z up, named bodies and the current joint pose. Keep the JSON project alongside STEP to preserve editable design intent. SOLIDWORKS documents [STEP import](https://help.solidworks.com/2024/english/SolidWorks/sldworks/t_reading_step_iges_acis_sw.htm?id=18.18.8). Our automated round trip uses Open CASCADE. Native SOLIDWORKS import has yet to be tested.

- Open CASCADE makes true cylinders, annuli, spheres, revolutions and extrusions where supported. Chamfered planar parts, gears and mesh-derived parts retain planar or polygonal features. The triangle preview is a separate approximation.
- A STEP reference is limited to 50 MiB and one million triangles after meshing. RigForge validates the incoming shape and requires solid bodies. Placement offsets apply to file coordinates. The preview and STEP writer share joint transforms.
- Supplier names, parametric sketches, constraints, layers and materials may be lost on import. A reference can contain many bodies and moves as a unit. Keep the supplier original. A successful B-rep check establishes neither design tolerances nor assembly fit.

## Browser-first rollout

1. **Qualification.** Import the lamp, a rotated ring and a known supplier part into a customer's authorized [SOLIDWORKS xDesign](https://www.solidworks.com/product/solidworks-xdesign) environment. Confirm the role supports the chosen exchange format. Record units, body count, centre distances, bounding dimensions and volumes against an independent reference. Repeat after editing one joint. Fail the handoff if bodies disappear, axes flip or dimensions exceed the project's declared tolerances.
2. **Persistent references.** Extend the project schema with supplier URL, SKU, revision, content hash, units, frame, named attachment points and user-approved material data. Support multiple instances. Keep customer files local by default and request a matching file when missing. Resolve coincident planes and concentric axes with explicit remaining degrees of freedom. Detect unsatisfied constraints and interferences before accepting a placement.
3. **3DEXPERIENCE handoff.** Obtain a test tenant, assigned roles, authorized API documentation and an approved application registration. Verify supported document and product operations for that tenant first. Prototype a user-initiated upload into one sandbox collaborative space, store the returned revision ID, and verify readback. Test revocation, conflicts, retries and permissions before enabling updates. Keep tokens outside project files. This connector has not been implemented.
4. **Optional native authoring.** If editable SLDPRT or SLDASM files are required, run a separate adapter on a licensed Windows workstation with SOLIDWORKS. Map supported sketches to [native extrusions](https://help.solidworks.com/2024/english/api/sldworksapi/solidworks.interop.sldworks~solidworks.interop.sldworks.ifeaturemanager~featureextrusion3.html) and component frames to [assembly operations](https://help.solidworks.com/2026/English/api/sldworksapi/SolidWorks.Interop.sldworks~SolidWorks.Interop.sldworks.IAssemblyDoc_members.html). Report unsupported features explicitly. Rebuild, save, reopen and check geometry, mates and references. Confirm permitted automation and licensing with the customer and vendor before distribution.

A browser deployment of xDesign still requires vendor access. RigForge should continue working independently when no tenant or desktop installation is available. Native CAD parity also requires constrained sketches, toleranced drawings, machining features, assemblies, simulation and manufacturing workflows beyond this release.
