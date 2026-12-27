# Sinh phím tắt "Mở bằng Linh_Tc": nhận file từ bảng chia sẻ, mở thẳng trong bản web
import plistlib
A, B = "6E1B7C52-0F0B-4E0E-9C55-3D0B6D1F0A01", "6E1B7C52-0F0B-4E0E-9C55-3D0B6D1F0A02"
U = "https://lovemoon1288-svg.github.io/xem-cad/#f="
out = lambda i, n: {"OutputUUID": i, "Type": "ActionOutput", "OutputName": n}
att = lambda v: {"Value": v, "WFSerializationType": "WFTextTokenAttachment"}
act = lambda n, **p: {"WFWorkflowActionIdentifier": "is.workflow.actions." + n, "WFWorkflowActionParameters": p}
wf = {
    "WFWorkflowMinimumClientVersion": 900, "WFWorkflowMinimumClientVersionString": "900", "WFWorkflowClientVersion": "2302.0.4",
    "WFWorkflowIcon": {"WFWorkflowIconStartColor": 4282601983, "WFWorkflowIconGlyphNumber": 59511},
    "WFWorkflowTypes": ["ActionExtension"], "WFWorkflowHasShortcutInputVariables": True, "WFWorkflowImportQuestions": [],
    "WFWorkflowInputContentItemClasses": ["WFGenericFileContentItem"], "WFWorkflowOutputContentItemClasses": [],
    "WFWorkflowActions": [
        act("base64encode", WFEncodeMode="Encode", WFBase64LineBreakMode="None", WFInput=att({"Type": "ExtensionInput"}), UUID=A),
        act("setclipboard", WFInput=att(out(A, "Base64 Encoded"))),
        act("gettext", UUID=B, WFTextActionText={"Value": {"string": U + "\ufffc", "attachmentsByRange": {"{%d, 1}" % len(U): out(A, "Base64 Encoded")}}, "WFSerializationType": "WFTextTokenString"}),
        act("openurl", WFInput=att(out(B, "Text"))),
    ],
}
plistlib.dump(wf, open("out/Mo bang Linh_Tc.shortcut", "wb"), fmt=plistlib.FMT_BINARY)
