import { useState } from "react";
import { Alert, Button, Form, Input, Modal, Upload } from "@tuyile/ui";
import { parsePresentationTable } from "@tuyile/contracts";

export function PresentationDataDialog({
  onClose,
  onAdd,
}: {
  onClose: () => void;
  onAdd: (label: string, rows: string[][]) => void;
}) {
  const [form] = Form.useForm<{ label: string; data: string }>();
  const [error, setError] = useState("");
  return (
    <Modal title="添加数据表" open onCancel={onClose} footer={null}>
      <Form
        form={form}
        layout="vertical"
        onFinish={({ label, data }) => {
          const rows = parsePresentationTable(data);
          if (!rows) {
            setError(
              "请提供 2–8 列、最多 40 行数据的 CSV 或制表符表格，并保留首行列名。",
            );
            return;
          }
          onAdd(label.trim(), rows);
        }}
      >
        <Upload
          accept=".csv,.tsv"
          showUploadList={false}
          beforeUpload={(file) => {
            if (file.size > 160000) {
              setError("数据文件超过 160 KB。");
              return false;
            }
            void file
              .text()
              .then((data) => {
                form.setFieldsValue({ label: file.name.slice(0, 120), data });
                setError("");
              })
              .catch(() => setError("无法读取数据文件。"));
            return false;
          }}
        >
          <Button type="button">选择 CSV 或 TSV</Button>
        </Upload>
        <Form.Item
          name="label"
          label="数据表名称"
          rules={[{ required: true, whitespace: true }]}
        >
          <Input maxLength={120} />
        </Form.Item>
        <Form.Item
          name="data"
          label="表格数据"
          rules={[{ required: true, whitespace: true }]}
        >
          <Input.TextArea
            maxLength={40000}
            rows={8}
            placeholder={"季度,完成事项\n一季度,24\n二季度,38"}
          />
        </Form.Item>
        {error && <Alert type="error" title={error} />}
        <Button type="submit" className="primary">
          加入画布
        </Button>
      </Form>
    </Modal>
  );
}
