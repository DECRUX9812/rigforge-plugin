# Integration record

At review time the repository had 34 open pull requests. The integration branch contains 33 of their heads by ancestry. The original pull requests were left open. No change to master is required to test Studio.

- #183 collected #147, #148, #149, #152, #153, #179, #180 and #182. This included PCB detailing, interaction and scene work.
- #184 through #200 extended that work across different demo branches. The combined history includes the deployment script from #190. The standalone app does not invoke that script.
- #201, #203 through #207 supplied later integration, verification and interaction changes. #208 contributed yaw-aware scene spacing, overlap reporting and per-machine firmware. The merge retained the later actuator accounting and tests.
- #181 was a divergent scene implementation whose channel count disagreed with the BOM. The consolidated branch uses the alternate scene implementation. Do not merge #181 over it.

The new browser entry point imports the shared engine without the plugin page or registration layer. The legacy bundles remain in the repository for regression checks. Their STEP writer differs from Studio's Open CASCADE writer. Use Studio to exchange solids.

Follow-up fixes include rotor rotation about the common hub, the soil-hauling brief regression, degenerate gear triangles, unloaded leg torque estimates and validation of custom geometry. The rendering gates check missing canvases and page errors. The standalone tests exercise the offline bundle and static web bundle separately.
