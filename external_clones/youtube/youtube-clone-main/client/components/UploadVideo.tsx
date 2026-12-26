import {
  Modal,
  Button,
  Group,
  Text,
  Progress,
  Stack,
  TextInput,
  Textarea,
  Switch,
  Alert,
} from "@mantine/core";
import { useState } from "react";
import { Dropzone } from "@mantine/dropzone";
import { AlertCircle, CloudUpload, VideoPlus } from "tabler-icons-react";
import { useMutation, useQueryClient } from "react-query";
import { updateVideo, uploadVideo } from "../api";
import { showNotification } from "@mantine/notifications";
import { QueryKeys, Video } from "../types";
import { useMe } from "../context/me";
import styles from "../styles/YouTube.module.css";

function UploadVideo() {
  const queryClient = useQueryClient();
  const { user } = useMe();
  const [opened, setOpened] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploadedVideo, setUploadedVideo] = useState<Video | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [published, setPublished] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

  const resetState = () => {
    setProgress(0);
    setUploadedVideo(null);
    setTitle("");
    setDescription("");
    setPublished(true);
    setErrorMsg("");
  };

  const refreshAllFeeds = () => {
    queryClient.invalidateQueries(QueryKeys.videos);
    queryClient.invalidateQueries(QueryKeys.myVideos);
    queryClient.invalidateQueries(QueryKeys.subscriptions);
    if (user?._id) {
      queryClient.invalidateQueries(["channelVideos", user._id]);
      queryClient.invalidateQueries(["channelProfile", user._id]);
    }
  };

  const uploadMutation = useMutation(uploadVideo, {
    onSuccess: (data) => {
      setUploadedVideo(data);
      setTitle(data.title && data.title !== "Untitled Video" ? data.title : "");
      setDescription(data.description || "");
      setPublished(data.published !== false);
      setErrorMsg("");
      refreshAllFeeds();
    },
    onError: (err: any) => {
      setProgress(0);
      setErrorMsg(
        err?.response?.data || err?.message || "Video upload failed."
      );
    },
  });

  const saveMutation = useMutation(updateVideo, {
    onSuccess: () => {
      refreshAllFeeds();
      showNotification({
        title: "Video published",
        message: published
          ? "Your video is now live on the Home page and your channel."
          : "Your video has been saved as private.",
        color: "green",
      });
      setOpened(false);
      resetState();
    },
    onError: (err: any) => {
      setErrorMsg(
        err?.response?.data || err?.message || "Failed to save video details."
      );
    },
  });

  function handleDrop(files: File[]) {
    const file = files[0];
    if (!file) return;
    setErrorMsg("");
    setProgress(1);

    const guessedTitle = file.name.replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " ");
    setTitle(guessedTitle);

    const formData = new FormData();
    formData.append("video", file);
    formData.append("title", guessedTitle);
    formData.append("published", "true");

    uploadMutation.mutate({
      formData,
      config: {
        onUploadProgress: (progressEvent: any) => {
          if (!progressEvent.total) return;
          const percent = Math.round(
            (progressEvent.loaded * 100) / progressEvent.total
          );
          setProgress(percent);
        },
      },
    });
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!uploadedVideo) return;
    if (!title.trim()) {
      setErrorMsg("Please enter a video title.");
      return;
    }
    setErrorMsg("");
    saveMutation.mutate({
      videoId: uploadedVideo.videoId,
      title: title.trim(),
      description: description.trim(),
      published,
    });
  }

  return (
    <>
      <Modal
        closeOnClickOutside={false}
        onClose={() => {
          setOpened(false);
          resetState();
        }}
        opened={opened}
        title="Upload video"
        size="lg"
        radius="md"
      >
        <Stack spacing="md">
          {errorMsg && (
            <Alert
              icon={<AlertCircle size={16} />}
              color="red"
              title="Upload issue"
            >
              {errorMsg}
            </Alert>
          )}

          {progress === 0 && !uploadedVideo && (
            <Dropzone
              onDrop={handleDrop}
              accept={["video/mp4", "video/webm", "video/quicktime"]}
              multiple={false}
            >
              {() => (
                <Group
                  position="center"
                  spacing="sm"
                  direction="column"
                  style={{ minHeight: "34vh", justifyContent: "center" }}
                >
                  <CloudUpload size={44} color="#606060" />
                  <Text size="md" weight={600}>
                    Drag and drop video files to upload
                  </Text>
                  <Text size="xs" color="dimmed">
                    Supports MP4, WebM, and MOV
                  </Text>
                </Group>
              )}
            </Dropzone>
          )}

          {progress > 0 && (
            <div>
              <Text size="sm" weight={500} mb={6}>
                {uploadedVideo
                  ? "Upload complete — add details below"
                  : `Uploading... ${progress}%`}
              </Text>
              <Progress
                size="lg"
                color={uploadedVideo ? "green" : "red"}
                value={progress}
                radius="xl"
              />
            </div>
          )}

          {uploadedVideo && (
            <form onSubmit={handleSave}>
              <Stack spacing="sm">
                <TextInput
                  label="Title"
                  required
                  placeholder="Give your video a clear title"
                  value={title}
                  onChange={(e) => setTitle(e.currentTarget.value)}
                />

                <Textarea
                  label="Description"
                  placeholder="Tell viewers about your video"
                  minRows={3}
                  value={description}
                  onChange={(e) => setDescription(e.currentTarget.value)}
                />

                <Switch
                  label="Publish publicly (show on Home page)"
                  checked={published}
                  onChange={(e) => setPublished(e.currentTarget.checked)}
                />

                <Group position="right" mt="xs">
                  <Button
                    variant="default"
                    onClick={() => {
                      setOpened(false);
                      resetState();
                    }}
                  >
                    Close
                  </Button>
                  <Button
                    type="submit"
                    color="red"
                    loading={saveMutation.isLoading}
                  >
                    Save &amp; {published ? "Publish" : "Keep Private"}
                  </Button>
                </Group>
              </Stack>
            </form>
          )}
        </Stack>
      </Modal>

      <button
        type="button"
        className={styles.createBtn}
        onClick={() => setOpened(true)}
      >
        <VideoPlus size={19} />
        <span>Create</span>
      </button>
    </>
  );
}

export default UploadVideo;
